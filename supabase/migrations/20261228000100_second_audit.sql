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

  ELSIF TG_TABLE_NAME = 'session_registrations' THEN
    IF EXISTS (SELECT 1 FROM public.session_registrations WHERE user_id = auth.uid() AND session_id = NEW.session_id) THEN
      RAISE EXCEPTION 'You are already registered for this session.' USING ERRCODE = '23505';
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
  FOREACH t IN ARRAY ARRAY['booking_requests', 'session_reports', 'topic_suggestions', 'poll_votes', 'session_registrations', 'mentors'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE WARNING 'Table public.% does not exist, skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS b_limit_inserts ON public.%I', t);
    EXECUTE format('CREATE TRIGGER b_limit_inserts BEFORE INSERT ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.limit_user_inserts()', t);
  END LOOP;
END $$;

-- A vote moved over from another poll would be a second vote there.
CREATE OR REPLACE FUNCTION public.keep_vote_in_poll()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.poll_id IS DISTINCT FROM OLD.poll_id THEN
    RAISE EXCEPTION 'A vote cannot be moved to another poll.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS b_keep_vote_in_poll ON public.poll_votes;
CREATE TRIGGER b_keep_vote_in_poll BEFORE UPDATE ON public.poll_votes
FOR EACH ROW EXECUTE FUNCTION public.keep_vote_in_poll();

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
  -- Each move emails the student.
  IF current_user IN ('anon', 'authenticated') AND NOT public.app_is_admin() AND OLD.status = 'time_confirmed'
     AND (NEW.confirmed_date IS DISTINCT FROM OLD.confirmed_date OR NEW.confirmed_time IS DISTINCT FROM OLD.confirmed_time)
     AND (SELECT count(*) FROM public.chat_messages WHERE booking_request_id = OLD.id AND is_system
          AND message LIKE 'Session rescheduled to%') >= 5 THEN
    RAISE EXCEPTION 'This session has been moved 5 times already. Please contact support.';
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
  SELECT array_agg(DISTINCT label) INTO changed FROM (VALUES
    ('full_name', 'Full Name'), ('profile_photo_url', 'Photo'), ('personal_email', 'Email'), ('phone_number', 'Phone'),
    ('whatsapp_number', 'WhatsApp'), ('city', 'City'), ('bio', 'Bio'), ('top_achievement', 'Top Achievement'),
    ('help_statement', 'Help Statement'), ('milestones', 'Milestones'), ('achievements', 'Achievements'),
    ('achievement_proof_urls', 'Achievement Proof'), ('journey_tags', 'Journey Tags'), ('areas_of_expertise', 'Expertise'),
    ('languages_known', 'Languages'), ('availability_time', 'Availability'), ('session_durations', 'Session Durations'),
    ('pricing', 'Pricing'), ('current_organization', 'Organization'), ('college_name', 'College'),
    ('govt_id_url', 'ID Proof'), ('linkedin_url', 'LinkedIn'),
    ('branch', 'Branch'), ('degree_type', 'Degree'), ('graduation_year', 'Graduation Year'), ('exam_category', 'Exam Category'),
    ('exam_branch', 'Exam Branch'), ('years_of_experience', 'Experience'), ('mentor_tag', 'Mentor Tag'), ('mentor_tag_other', 'Mentor Tag'),
    ('goals', 'Goals'), ('payout_type', 'Payout Details'), ('upi_id', 'Payout Details'), ('bank_account_number', 'Payout Details'),
    ('bank_ifsc', 'Payout Details'), ('bank_account_holder', 'Payout Details')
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
-- 6. Any signed-in user could ask for the terms between any student and any
--    mentor, and learn from the answer whether the two had met. Same function
--    as in the first file, with a check on who asks.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_booking_terms(
  p_mentor_id uuid, p_student_id uuid, p_booking_id uuid, p_minutes int,
  OUT available boolean, OUT own_profile boolean, OUT is_paid boolean,
  OUT payment_status text, OUT amount numeric, OUT is_free_intro boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  m         public.mentors%ROWTYPE;
  raw_price text;
BEGIN
  IF NOT (p_student_id IS NOT DISTINCT FROM auth.uid() OR public.app_owns_mentor(p_mentor_id)) THEN
    RAISE EXCEPTION 'Not authorised' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.mentors WHERE id = p_mentor_id;
  available     := FOUND AND m.application_status = 'approved' AND coalesce(m.verified, false) AND NOT m.is_archived;
  own_profile   := coalesce(m.user_id = p_student_id, false);
  is_paid       := coalesce(m.is_paid, false);
  is_free_intro := false;

  raw_price := coalesce(to_jsonb(m.pricing) ->> (p_minutes || ' min'), to_jsonb(m.pricing) ->> p_minutes::text);
  IF raw_price ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN
    amount := raw_price::numeric;
  END IF;
  IF amount <= 0 THEN amount := NULL; END IF;

  IF NOT is_paid THEN
    IF coalesce(private.setting('free_mode'), 'true') = 'true' THEN
      amount := NULL;
    ELSIF coalesce(m.free_intro_session, false) AND p_minutes = 15 AND NOT EXISTS (
      SELECT 1 FROM public.booking_requests b
      WHERE b.student_id = p_student_id AND b.mentor_id = p_mentor_id
        AND b.id <> p_booking_id AND b.status IN ('time_confirmed', 'completed')
    ) THEN
      amount := NULL;
      is_free_intro := true;
    END IF;
  END IF;
  payment_status := CASE WHEN is_paid OR amount IS NOT NULL THEN 'pending' ELSE 'not_required' END;
END;
$$;

-- The options of a poll that is still a draft were public.
CREATE OR REPLACE FUNCTION public.app_poll_is_public(p_poll_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.polls WHERE id = p_poll_id AND status IN ('active', 'closed')) $$;
GRANT EXECUTE ON FUNCTION public.app_poll_is_public(uuid) TO anon, authenticated;
DROP POLICY IF EXISTS app_limit_select ON public.poll_options;
CREATE POLICY app_limit_select ON public.poll_options AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.app_poll_is_public(poll_id) OR public.app_is_admin());

-- -----------------------------------------------------------------------------
-- 7. Size. Text columns take up to 1 GB, enough to stall every page that lists them.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limit_row_size()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE size int := length(to_jsonb(NEW)::text);
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() OR size <= TG_ARGV[0]::int THEN
    RETURN NEW;
  END IF;
  -- A row that is already larger may still be edited, as long as it does not grow.
  IF TG_OP = 'UPDATE' AND size <= length(to_jsonb(OLD)::text) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'That is too long. Please shorten your text.';
END;
$$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('mentors', 60000), ('session_registrations', 10000), ('session_reports', 10000),
    ('session_ratings', 10000), ('student_profiles', 2000), ('topic_suggestions', 10000)) AS v(tbl, max) LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS c_limit_row_size ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER c_limit_row_size BEFORE INSERT OR UPDATE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.limit_row_size(%s)', r.tbl, r.max);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 8. A profile photo on somebody else's server tells its owner the address of
--    every visitor, and can be changed after the admin has looked at it
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_is_our_photo(p_url text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(p_url, '') = '' OR starts_with(p_url,
    replace(private.setting('functions_url'), '/functions/v1', '') || '/storage/v1/object/public/profile-photos/')
$$;

CREATE OR REPLACE FUNCTION public.guard_mentor_photo()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.app_is_admin()
     AND (TG_OP = 'INSERT' OR NEW.profile_photo_url IS DISTINCT FROM OLD.profile_photo_url)
     AND NOT public.app_is_our_photo(NEW.profile_photo_url) THEN
    RAISE EXCEPTION 'Please upload your photo here instead of linking to it.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS b_guard_mentor_photo ON public.mentors;
CREATE TRIGGER b_guard_mentor_photo BEFORE INSERT OR UPDATE ON public.mentors
FOR EACH ROW EXECUTE FUNCTION public.guard_mentor_photo();

-- -----------------------------------------------------------------------------
-- 9. Uploads: at most 50 a day each, and only an admin may replace or delete.
--    The website always uploads a new file, so nobody else needs to; a mentor
--    could swap the ID that was checked, or delete it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_uploads_today()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT count(*) FROM storage.objects WHERE owner_id = auth.uid()::text AND created_at > now() - interval '24 hours' $$;

DO $$
BEGIN
  DROP POLICY IF EXISTS app_upload_limit ON storage.objects;
  CREATE POLICY app_upload_limit ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND (public.app_uploads_today() < 50 OR public.app_is_admin()));
  DROP POLICY IF EXISTS app_update_limit ON storage.objects;
  CREATE POLICY app_update_limit ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
    USING (public.app_is_admin());
  DROP POLICY IF EXISTS app_delete_limit ON storage.objects;
  CREATE POLICY app_delete_limit ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
    USING (public.app_is_admin());
EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN
  RAISE WARNING 'STORAGE LIMITS NOT SET (%).', SQLERRM;
END $$;

-- -----------------------------------------------------------------------------
-- 10. Functions that run with owner rights must not look names up in schemas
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

GRANT EXECUTE ON FUNCTION public.app_my_email(), public.app_is_our_photo(text), public.app_uploads_today() TO anon, authenticated;

COMMIT;
