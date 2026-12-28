-- =============================================================================
-- Second security audit. Run after the two 20261227 files, and again after them
-- if they are ever re-run. Idempotent, one transaction.
-- The triggers sort after a_guard_*, so they see the values those have cleaned.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Who voted for what, and who rated whom, was readable by anyone
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS app_limit_select ON public.poll_votes;
CREATE POLICY app_limit_select ON public.poll_votes AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (user_id = auth.uid() OR public.app_is_admin());

CREATE OR REPLACE FUNCTION public.poll_vote_counts()
RETURNS TABLE (poll_id uuid, option_id uuid, votes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT v.poll_id, v.option_id, count(*) FROM public.poll_votes v
  JOIN public.polls p ON p.id = v.poll_id AND p.status IN ('active', 'closed')
  GROUP BY v.poll_id, v.option_id
$$;
GRANT EXECUTE ON FUNCTION public.poll_vote_counts() TO anon, authenticated;

-- Visitors see mentors.rating, the average. The rows name the student.
DROP POLICY IF EXISTS app_limit_select ON public.session_ratings;
CREATE POLICY app_limit_select ON public.session_ratings AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (rated_by = auth.uid() OR public.app_owns_mentor(mentor_id) OR public.app_is_admin());

-- -----------------------------------------------------------------------------
-- 2. Limits that existed only in the browser. Each request and report sends an
--    email, so without them one account could flood a mentor or the admins.
-- -----------------------------------------------------------------------------
-- The email on a suggestion was whatever the browser sent.
CREATE OR REPLACE FUNCTION public.app_my_email()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT email::text FROM auth.users WHERE id = auth.uid() $$;

CREATE OR REPLACE FUNCTION public.limit_user_inserts()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;
  -- One at a time per person, so that parallel calls cannot slip past a count.
  PERFORM pg_advisory_xact_lock(hashtextextended(TG_TABLE_NAME || coalesce(auth.uid()::text, ''), 0));

  IF TG_TABLE_NAME = 'booking_requests' THEN
    IF EXISTS (SELECT 1 FROM public.booking_requests WHERE student_id = auth.uid()
               AND mentor_id = NEW.mentor_id AND status IN ('pending', 'accepted', 'time_confirmed')) THEN
      RAISE EXCEPTION 'You already have an open request with this mentor.';
    END IF;
    IF (SELECT count(*) FROM public.booking_requests WHERE student_id = auth.uid()
        AND created_at > now() - interval '24 hours') >= 10 THEN
      RAISE EXCEPTION 'You have sent 10 requests today. Please try again tomorrow.';
    END IF;

  ELSIF TG_TABLE_NAME = 'session_reports' THEN
    IF (SELECT count(*) FROM public.session_reports WHERE reported_by = auth.uid()
        AND booking_request_id = NEW.booking_request_id AND status = 'open') >= 3 THEN
      RAISE EXCEPTION 'You already have 3 open reports for this session. Our team will get back to you.';
    END IF;

  ELSIF TG_TABLE_NAME = 'topic_suggestions' THEN
    IF (SELECT count(*) FROM public.topic_suggestions WHERE user_id = auth.uid() AND status = 'new') >= 3 THEN
      RAISE EXCEPTION 'You already have 3 suggestions waiting for review.';
    END IF;
    IF length(NEW.title) > 200 THEN
      RAISE EXCEPTION 'Title is too long (200 characters maximum).';
    END IF;
    NEW.email := public.app_my_email();

  ELSIF TG_TABLE_NAME = 'poll_votes' THEN
    IF EXISTS (SELECT 1 FROM public.poll_votes WHERE user_id = auth.uid() AND poll_id = NEW.poll_id) THEN
      RAISE EXCEPTION 'You have already voted in this poll.';
    END IF;

  ELSIF TG_TABLE_NAME = 'mentors' THEN
    IF EXISTS (SELECT 1 FROM public.mentors WHERE user_id = auth.uid()) THEN
      RAISE EXCEPTION 'You already have a mentor application.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['booking_requests', 'session_reports', 'topic_suggestions', 'poll_votes', 'mentors'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE WARNING 'Table public.% does not exist, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS b_limit_inserts ON public.%I', t);
    EXECUTE format('CREATE TRIGGER b_limit_inserts BEFORE INSERT ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.limit_user_inserts()', t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Moving a session cleared the student's answer, so a mentor could make a
--    "this did not happen" complaint disappear before an admin saw it
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.keep_session_answers()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.app_is_admin()
     AND (OLD.needs_review OR OLD.student_outcome IS NOT NULL)
     AND (NEW.confirmed_date IS DISTINCT FROM OLD.confirmed_date OR NEW.confirmed_time IS DISTINCT FROM OLD.confirmed_time) THEN
    RAISE EXCEPTION 'The student has already answered about this session, so it cannot be moved. Please contact support.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS b_keep_session_answers ON public.booking_requests;
CREATE TRIGGER b_keep_session_answers BEFORE UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.keep_session_answers();

-- -----------------------------------------------------------------------------
-- 4. The admin's list of mentor edits was written by the mentor's own browser.
--    An approved mentor could change their name and leave no trace.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_mentor_edits()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  before  jsonb := to_jsonb(OLD);
  after   jsonb := to_jsonb(NEW);
  changed text[];
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;
  SELECT array_agg(label) INTO changed FROM (VALUES
    ('full_name', 'Full Name'), ('profile_photo_url', 'Photo'), ('personal_email', 'Email'), ('phone_number', 'Phone'),
    ('whatsapp_number', 'WhatsApp'), ('city', 'City'), ('bio', 'Bio'), ('top_achievement', 'Top Achievement'),
    ('help_statement', 'Help Statement'), ('milestones', 'Milestones'), ('achievements', 'Achievements'),
    ('achievement_proof_urls', 'Achievement Proof'), ('journey_tags', 'Journey Tags'), ('areas_of_expertise', 'Expertise'),
    ('languages_known', 'Languages'), ('availability_time', 'Availability'), ('session_durations', 'Session Durations'),
    ('pricing', 'Pricing'), ('current_organization', 'Organization'), ('college_name', 'College'),
    ('govt_id_url', 'ID Proof'), ('linkedin_url', 'LinkedIn')
  ) AS f(col, label)
  WHERE coalesce(before ->> col, '') <> coalesce(after ->> col, '');

  IF changed IS NULL THEN
    after := jsonb_build_object('last_edited_fields', before -> 'last_edited_fields', 'profile_updated_at', before -> 'profile_updated_at');
  ELSE
    -- The admin page covers 30 days: a second edit must not hide the first.
    IF OLD.profile_updated_at > now() - interval '30 days' AND jsonb_typeof(before -> 'last_edited_fields') = 'array' THEN
      SELECT array_agg(DISTINCT x) INTO changed
      FROM unnest(changed || ARRAY(SELECT jsonb_array_elements_text(before -> 'last_edited_fields'))) x;
    END IF;
    after := jsonb_build_object('last_edited_fields', to_jsonb(changed), 'profile_updated_at', now());
  END IF;
  RETURN jsonb_populate_record(NEW, after);
END;
$$;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS profile_updated_at timestamptz;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS last_edited_fields text[];
DROP TRIGGER IF EXISTS b_log_mentor_edits ON public.mentors;
CREATE TRIGGER b_log_mentor_edits BEFORE UPDATE ON public.mentors
FOR EACH ROW EXECUTE FUNCTION public.log_mentor_edits();

-- -----------------------------------------------------------------------------
-- 5. Functions that run with owner rights must not look names up in schemas
--    the caller chose
-- -----------------------------------------------------------------------------
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prokind = 'f'
      AND NOT coalesce(array_to_string(p.proconfig, ',') LIKE '%search_path%', false)
  LOOP
    BEGIN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', f.sig);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE WARNING 'Could not fix the search path of %', f.sig;
    END;
  END LOOP;
END $$;

COMMIT;
