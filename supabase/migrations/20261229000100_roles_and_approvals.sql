-- =============================================================================
-- Roles: what admins may do everywhere, and what mentors may only propose.
-- Run after 20261228000400. Idempotent, one transaction.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Admins. The app_limit_ policies narrow access but never give it, so an
--    admin still depended on policies made by hand. Issue reports had none, and
--    no admin could read them. The app_limit_ policies still apply on top: not
--    even an admin can vote, rate or write messages in somebody else's name.
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mentors', 'booking_requests', 'chat_messages', 'session_reports', 'session_ratings', 'session_registrations',
                           'student_profiles', 'mentor_payout_settings', 'topic_suggestions', 'speakers', 'workshop_sessions',
                           'polls', 'poll_options', 'poll_votes'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS app_admin_all ON public.%I', t);
    EXECUTE format('CREATE POLICY app_admin_all ON public.%I FOR ALL TO authenticated
                    USING (public.app_is_admin()) WITH CHECK (public.app_is_admin())', t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. What mentors propose. Nobody can write to this table through the API: the
--    three functions below are the only way in, and only the admin's one publishes.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mentor_submissions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id    uuid NOT NULL REFERENCES public.mentors(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('session', 'video', 'poll')),
  details      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_at  timestamptz,
  reviewed_by  uuid,
  published_id uuid
);
CREATE INDEX IF NOT EXISTS mentor_submissions_mentor ON public.mentor_submissions (mentor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mentor_submissions_status ON public.mentor_submissions (status, created_at);
ALTER TABLE public.mentor_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mentor_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mentor_submissions TO authenticated;
GRANT ALL ON public.mentor_submissions TO service_role;
DROP POLICY IF EXISTS app_limit_select ON public.mentor_submissions;
CREATE POLICY app_limit_select ON public.mentor_submissions AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.app_owns_mentor(mentor_id) OR public.app_is_admin());
DROP POLICY IF EXISTS "Mentors see their own, admins see all" ON public.mentor_submissions;
CREATE POLICY "Mentors see their own, admins see all" ON public.mentor_submissions FOR SELECT TO authenticated
  USING (public.app_owns_mentor(mentor_id) OR public.app_is_admin());

-- A trimmed text field, or an error that names it.
CREATE OR REPLACE FUNCTION private.text_field(p_details jsonb, p_key text, p_label text, p_max int, p_required boolean)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
DECLARE v text := nullif(btrim(p_details ->> p_key), '');
BEGIN
  IF p_details ? p_key AND jsonb_typeof(p_details -> p_key) NOT IN ('string', 'null') THEN
    RAISE EXCEPTION '% is not valid.', p_label;
  END IF;
  IF v IS NULL AND p_required THEN RAISE EXCEPTION '% is required.', p_label; END IF;
  IF length(v) > p_max THEN RAISE EXCEPTION '% is too long (% characters maximum).', p_label, p_max; END IF;
  RETURN v;
END;
$$;

-- Keeps only the fields we know, so a proposal cannot carry a price or a status.
CREATE OR REPLACE FUNCTION private.check_submission(p_kind text, p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
DECLARE
  link     text;
  day      text;
  clock    text;
  start_at timestamptz;
  options  jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'Please fill in the form.'; END IF;

  IF p_kind = 'video' THEN
    link := private.text_field(p, 'url', 'Video link', 500, true);
    IF link !~* '^https://[^\s<>"]+$' THEN RAISE EXCEPTION 'Paste the full video link, starting with https://'; END IF;
    RETURN jsonb_build_object('title', private.text_field(p, 'title', 'Title', 200, true), 'url', link,
                              'description', private.text_field(p, 'description', 'Description', 1000, false));

  ELSIF p_kind = 'session' THEN
    link := private.text_field(p, 'meet_link', 'Meeting link', 500, false);
    IF link !~* '^https://[^\s<>"]+$' THEN RAISE EXCEPTION 'Paste the full meeting link, starting with https://'; END IF;
    day   := private.text_field(p, 'session_date', 'Date', 10, true);
    clock := left(private.text_field(p, 'start_time', 'Start time', 8, true), 5);
    IF day !~ '^\d{4}-\d{2}-\d{2}$' OR clock !~ '^([01]\d|2[0-3]):[0-5]\d$' THEN RAISE EXCEPTION 'Choose a valid date and time.'; END IF;
    BEGIN
      start_at := public.app_ist_timestamp(day, clock);
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Choose a valid date and time.';
    END;
    IF start_at <= now() THEN RAISE EXCEPTION 'That date and time has already passed. Please choose a future time.'; END IF;
    IF start_at > now() + interval '1 year' THEN RAISE EXCEPTION 'Please choose a date within the next year.'; END IF;
    IF coalesce(p ->> 'duration_minutes', '') NOT IN ('60', '90') THEN RAISE EXCEPTION 'A session takes 60 or 90 minutes.'; END IF;
    IF nullif(p ->> 'capacity', '') IS NOT NULL
       AND (p ->> 'capacity' !~ '^\d{1,4}$' OR (p ->> 'capacity')::int NOT BETWEEN 1 AND 1000) THEN
      RAISE EXCEPTION 'The number of seats must be between 1 and 1000.';
    END IF;
    RETURN jsonb_build_object('title', private.text_field(p, 'title', 'Title', 200, true),
      'description', private.text_field(p, 'description', 'Description', 2000, true),
      'session_date', day, 'start_time', clock, 'duration_minutes', (p ->> 'duration_minutes')::int,
      'capacity', nullif(p ->> 'capacity', '')::int, 'meet_link', link);

  ELSIF p_kind = 'poll' THEN
    IF jsonb_typeof(p -> 'options') IS DISTINCT FROM 'array'
       OR jsonb_path_exists(p -> 'options', 'strict $[*] ? (@.type() != "string")') THEN
      RAISE EXCEPTION 'Add at least 2 answers.';
    END IF;
    SELECT jsonb_agg(btrim(o) ORDER BY n) INTO options
    FROM jsonb_array_elements_text(p -> 'options') WITH ORDINALITY AS x(o, n) WHERE btrim(o) <> '';
    IF coalesce(jsonb_array_length(options), 0) NOT BETWEEN 2 AND 8 THEN RAISE EXCEPTION 'A poll needs between 2 and 8 answers.'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(options) o WHERE length(o) > 120) THEN
      RAISE EXCEPTION 'An answer is too long (120 characters maximum).';
    END IF;
    IF (SELECT count(DISTINCT lower(o)) FROM jsonb_array_elements_text(options) o) <> jsonb_array_length(options) THEN
      RAISE EXCEPTION 'Two answers are the same.';
    END IF;
    RETURN jsonb_build_object('question', private.text_field(p, 'question', 'Question', 300, true),
                              'subtitle', private.text_field(p, 'subtitle', 'Explanation', 300, false), 'options', options);
  END IF;
  RAISE EXCEPTION 'Choose a session, a video or a poll.';
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_for_approval(p_kind text, p_details jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  me    uuid;
  clean jsonb;
  made  uuid;
BEGIN
  SELECT id INTO me FROM public.mentors
  WHERE user_id = auth.uid() AND application_status = 'approved' AND verified AND NOT is_archived LIMIT 1;
  IF me IS NULL THEN
    RAISE EXCEPTION 'Only approved mentors can propose sessions, videos and polls.' USING ERRCODE = '42501';
  END IF;
  clean := private.check_submission(p_kind, p_details);

  PERFORM pg_advisory_xact_lock(hashtextextended('submission' || me::text, 0));
  IF (SELECT count(*) FROM public.mentor_submissions WHERE mentor_id = me AND status = 'pending') >= 5 THEN
    RAISE EXCEPTION 'You already have 5 proposals waiting for approval.';
  END IF;
  IF (SELECT count(*) FROM public.mentor_submissions WHERE mentor_id = me AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You have sent 10 proposals today. Please try again tomorrow.';
  END IF;
  INSERT INTO public.mentor_submissions (mentor_id, kind, details) VALUES (me, p_kind, clean) RETURNING id INTO made;
  RETURN made;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_submission(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Withdrawn, not deleted, so that the daily limit above still counts it.
  UPDATE public.mentor_submissions SET status = 'rejected', review_note = 'Withdrawn by you.', reviewed_at = now()
  WHERE id = p_id AND status = 'pending' AND public.app_owns_mentor(mentor_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'This proposal is no longer waiting for approval.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_submission(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  s       public.mentor_submissions%ROWTYPE;
  m       public.mentors%ROWTYPE;
  d       jsonb;
  host    uuid;
  made    uuid;
BEGIN
  PERFORM private.require_admin();
  IF p_approve IS NULL THEN RAISE EXCEPTION 'A decision is required.'; END IF;
  IF length(p_note) > 1000 THEN RAISE EXCEPTION 'The note is too long (1000 characters maximum).'; END IF;
  IF NOT p_approve AND btrim(coalesce(p_note, '')) = '' THEN RAISE EXCEPTION 'Tell the mentor what to change.'; END IF;

  -- Locked, so that two admins cannot publish the same proposal twice.
  SELECT * INTO s FROM public.mentor_submissions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR s.status <> 'pending' THEN RAISE EXCEPTION 'This proposal has already been answered or withdrawn.'; END IF;

  IF p_approve THEN
    SELECT * INTO m FROM public.mentors WHERE id = s.mentor_id;
    IF m.application_status IS DISTINCT FROM 'approved' OR NOT coalesce(m.verified, false) OR m.is_archived THEN
      RAISE EXCEPTION 'This mentor is hidden or no longer approved.';
    END IF;
    d := private.check_submission(s.kind, s.details); -- the date may have passed since

    IF s.kind = 'video' THEN
      INSERT INTO public.resource_videos (title, url, description, speaker_name, is_published)
      VALUES (d ->> 'title', d ->> 'url', d ->> 'description', left(m.full_name, 200), true) RETURNING id INTO made;

    ELSIF s.kind = 'poll' THEN
      INSERT INTO public.polls (question, subtitle, status, nit_only)
      VALUES (d ->> 'question', d ->> 'subtitle', 'active', false) RETURNING id INTO made;
      INSERT INTO public.poll_options (poll_id, label, sort_order)
      SELECT made, o, n - 1 FROM jsonb_array_elements_text(d -> 'options') WITH ORDINALITY AS x(o, n);

    ELSE
      SELECT id INTO host FROM public.speakers WHERE mentor_id = m.id LIMIT 1;
      IF host IS NULL THEN
        INSERT INTO public.speakers (full_name, headline, photo_url, speaker_type, mentor_id, is_published)
        VALUES (m.full_name, coalesce(m.current_organization, m.college_name), m.profile_photo_url, 'alumni', m.id, true) RETURNING id INTO host;
      END IF;
      INSERT INTO public.workshop_sessions (title, description, speaker_id, session_date, start_time, duration_minutes,
                                            access_type, price_amount, capacity, meet_link, status)
      VALUES (d ->> 'title', d ->> 'description', host, (d ->> 'session_date')::date, (d ->> 'start_time')::time, (d ->> 'duration_minutes')::int,
              'free_for_all', 0, (d ->> 'capacity')::int, d ->> 'meet_link', 'upcoming') RETURNING id INTO made;
    END IF;
  END IF;

  UPDATE public.mentor_submissions
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, review_note = nullif(btrim(p_note), ''),
      reviewed_at = now(), reviewed_by = auth.uid(), published_id = made
  WHERE id = s.id;
  RETURN made;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_for_approval(text, jsonb), public.withdraw_submission(uuid),
  public.admin_review_submission(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_for_approval(text, jsonb), public.withdraw_submission(uuid),
  public.admin_review_submission(uuid, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION private.text_field(jsonb, text, text, int, boolean), private.check_submission(text, jsonb) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
