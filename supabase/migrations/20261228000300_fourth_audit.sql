-- =============================================================================
-- Fourth security audit. Run after 20261228000200. Idempotent, one transaction.
-- The triggers sort after a_guard_*, so they see the values those have cleaned.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. A mentor could save a profile without a name, or with an object where the
--    website expects a list. One such profile left the home page blank for all.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_mentor_shape()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  now_row jsonb := to_jsonb(NEW);
  old_row jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}' END;
  col     text;
  val     jsonb;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  IF (TG_OP = 'INSERT' OR NEW.full_name IS DISTINCT FROM OLD.full_name)
     AND (btrim(coalesce(NEW.full_name, '')) = '' OR length(NEW.full_name) > 120) THEN
    RAISE EXCEPTION 'Please enter your full name (120 characters maximum).';
  END IF;

  FOREACH col IN ARRAY ARRAY['session_durations', 'areas_of_expertise', 'languages_known', 'achievements', 'goals',
                             'journey_tags', 'achievement_proof_urls'] LOOP
    val := now_row -> col;
    CONTINUE WHEN val IS NULL OR val = 'null' OR val IS NOT DISTINCT FROM old_row -> col;
    IF jsonb_typeof(val) <> 'array' OR jsonb_path_exists(val, 'strict $[*] ? (@.type() != "string")') THEN
      RAISE EXCEPTION 'The list "%" is not valid.', replace(col, '_', ' ');
    END IF;
  END LOOP;

  val := now_row -> 'pricing';
  IF val IS NOT NULL AND val <> 'null' AND val IS DISTINCT FROM old_row -> 'pricing' THEN
    IF jsonb_typeof(val) <> 'object' OR EXISTS (
         SELECT 1 FROM jsonb_each(val) e WHERE jsonb_typeof(e.value) NOT IN ('string', 'number', 'null')
            OR (e.value #>> '{}') !~ '^\s*([0-9]{1,6}(\.[0-9]{1,2})?)?\s*$') THEN
      RAISE EXCEPTION 'Each price must be an amount in rupees, for example 499.';
    END IF;
  END IF;

  -- The clock is ours. A date far ahead kept a mentor "online" for ever.
  IF TG_OP = 'INSERT' THEN
    IF NEW.last_online_at IS NOT NULL THEN NEW.last_online_at := now(); END IF;
    IF NEW.profile_updated_at IS NOT NULL THEN NEW.profile_updated_at := now(); END IF;
  ELSIF NEW.last_online_at IS DISTINCT FROM OLD.last_online_at THEN
    NEW.last_online_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS b_check_mentor_shape ON public.mentors;
CREATE TRIGGER b_check_mentor_shape BEFORE INSERT OR UPDATE ON public.mentors
FOR EACH ROW EXECUTE FUNCTION public.check_mentor_shape();

-- Profiles saved like that before today: "online" until the job switches them off.
UPDATE public.mentors SET last_online_at = now() WHERE last_online_at > now();

-- -----------------------------------------------------------------------------
-- 2. Values a new row took from the browser: when it was made, and whether the
--    mentor was already paid, which would have locked the booking for good
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_server_values()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  cols jsonb := to_jsonb(NEW);
  ours jsonb;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(jsonb_object_agg(c, CASE WHEN TG_OP = 'INSERT' THEN to_jsonb(now()) ELSE to_jsonb(OLD) -> c END), '{}') INTO ours
  FROM unnest(ARRAY['created_at', 'registered_at']) c WHERE cols ? c;
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'booking_requests' THEN
    ours := ours || '{"payout_status": "not_applicable"}';
  END IF;
  RETURN jsonb_populate_record(NEW, ours);
END;
$$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['booking_requests', 'mentors', 'poll_votes', 'session_ratings', 'session_registrations',
                           'session_reports', 'topic_suggestions'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS b_set_server_values ON public.%I', t);
    EXECUTE format('CREATE TRIGGER b_set_server_values BEFORE INSERT OR UPDATE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.set_server_values()', t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Votes could be taken out of a poll after it had closed
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS app_limit_delete ON public.poll_votes;
CREATE POLICY app_limit_delete ON public.poll_votes AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING ((user_id = auth.uid() AND public.app_can_vote(poll_id, option_id)) OR public.app_is_admin());

-- -----------------------------------------------------------------------------
-- 4. Messages sent at the same moment could pass the limit together. Runs before
--    a_guard_chat_messages, which does the counting.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chat_one_at_a_time()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('chat' || coalesce(NEW.booking_request_id::text, ''), 0));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS a_chat_one_at_a_time ON public.chat_messages;
CREATE TRIGGER a_chat_one_at_a_time BEFORE INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.chat_one_at_a_time();

COMMIT;
