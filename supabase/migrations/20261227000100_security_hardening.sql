-- =============================================================================
-- Security hardening
--
-- The live database has tables, policies and functions that were created by hand
-- and are not in this repository. This file therefore does not rely on what is
-- already there. It uses three tools that hold regardless:
--   * BEFORE triggers that overwrite fields a normal user must not control
--   * RESTRICTIVE policies, which are ANDed with whatever policies exist
--   * explicit REVOKEs
-- It is idempotent and runs in one transaction: if anything fails, nothing changes.
-- =============================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Settings and secrets that only the database can read
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

INSERT INTO private.app_settings (key, value) VALUES
  -- While 'true', sessions with mentors who are not marked is_paid are free.
  -- Prices used to be decided in the browser, where a user could change them.
  ('free_mode', 'true'),
  ('functions_url', 'https://bzktgyzwirsxmtipnckr.supabase.co/functions/v1'),
  -- Proves to send-email that a call came from this database. The anon key,
  -- used until now, is public and proved nothing.
  ('internal_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION private.setting(p_key text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT value FROM private.app_settings WHERE key = p_key $$;

CREATE OR REPLACE FUNCTION public.verify_internal_secret(p_secret text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce(p_secret = private.setting('internal_secret'), false) $$;
REVOKE ALL ON FUNCTION public.verify_internal_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_internal_secret(text) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Identity helpers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id)
);

CREATE OR REPLACE FUNCTION public.app_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.admins WHERE user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.app_owns_mentor(p_mentor_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.mentors WHERE id = p_mentor_id AND user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.app_is_participant(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.booking_requests br
    LEFT JOIN public.mentors m ON m.id = br.mentor_id
    WHERE br.id = p_booking_id AND (br.student_id = auth.uid() OR m.user_id = auth.uid())
  )
$$;

-- Dates and times are entered as Indian time, wherever the user's device is.
CREATE OR REPLACE FUNCTION public.app_ist_timestamp(p_date text, p_time text)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT (p_date || ' ' || p_time)::timestamp AT TIME ZONE 'Asia/Kolkata' $$;

-- -----------------------------------------------------------------------------
-- 3. Columns used by the guards below
-- -----------------------------------------------------------------------------
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS is_paid boolean DEFAULT false;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS verified boolean DEFAULT false;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.mentors ADD COLUMN IF NOT EXISTS reviewed_by uuid;

ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS requested_duration_minutes int4;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS platform_fee numeric;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS mentor_payout numeric;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS payout_status text;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS payout_reference text;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS payout_paid_at timestamptz;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS reminder_sent boolean DEFAULT false;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS payment_due_at timestamptz;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS reminder_24h_sent boolean NOT NULL DEFAULT false;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS feedback_requested_at timestamptz;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS student_outcome text;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS mentor_outcome text;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS last_reminded_at timestamptz;

-- -----------------------------------------------------------------------------
-- 4. mentors: applicants cannot approve, verify, rate or price-unlock themselves
-- -----------------------------------------------------------------------------
-- The guards run as the caller (no SECURITY DEFINER) so current_user tells API
-- users apart from trusted code: the service role, SQL editor and definer functions.
CREATE OR REPLACE FUNCTION public.guard_mentors()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.user_id            := auth.uid();
    NEW.application_status := 'pending';
    NEW.verified           := false;
    NEW.is_paid            := false;
    NEW.rating             := NULL;
    NEW.is_archived        := false;
    NEW.review_note        := NULL;
    NEW.reviewed_at        := NULL;
    NEW.reviewed_by        := NULL;
    RETURN NEW;
  END IF;

  -- A rejected applicant may resubmit; no other status change is theirs to make.
  IF NOT (OLD.application_status = 'rejected' AND NEW.application_status = 'pending') THEN
    NEW.application_status := OLD.application_status;
  END IF;
  NEW.id          := OLD.id;
  NEW.user_id     := OLD.user_id;
  NEW.verified    := OLD.verified;
  NEW.is_paid     := OLD.is_paid;
  NEW.rating      := OLD.rating;
  NEW.is_archived := OLD.is_archived;
  NEW.review_note := OLD.review_note;
  NEW.reviewed_at := OLD.reviewed_at;
  NEW.reviewed_by := OLD.reviewed_by;

  -- What an admin checked must stay what is shown.
  IF OLD.application_status = 'approved' THEN
    NEW.college_name         := OLD.college_name;
    NEW.institution_other    := OLD.institution_other;
    NEW.govt_id_url          := OLD.govt_id_url;
    NEW.student_id_front_url := OLD.student_id_front_url;
    NEW.student_id_back_url  := OLD.student_id_back_url;
    NEW.linkedin_url         := OLD.linkedin_url;
  END IF;
  IF OLD.is_paid THEN
    NEW.pricing            := OLD.pricing;
    NEW.session_durations  := OLD.session_durations;
    NEW.free_intro_session := OLD.free_intro_session;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS a_guard_mentors ON public.mentors;
CREATE TRIGGER a_guard_mentors BEFORE INSERT OR UPDATE ON public.mentors
FOR EACH ROW EXECUTE FUNCTION public.guard_mentors();

-- -----------------------------------------------------------------------------
-- 5. booking_requests: price, payment, payout and outcome are decided here
-- -----------------------------------------------------------------------------
-- Definer because a student cannot read the mentors table directly.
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

CREATE OR REPLACE FUNCTION public.guard_booking_requests()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  req      public.booking_requests%ROWTYPE;
  terms    record;
  mins     int;
  start_at timestamptz;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.student_id := auth.uid();
    NEW.requested_duration_minutes := coalesce(NEW.requested_duration_minutes, 30);
    IF NEW.requested_duration_minutes NOT BETWEEN 5 AND 240 THEN
      RAISE EXCEPTION 'Invalid session duration.';
    END IF;
    IF length(NEW.initial_message) > 2000 THEN
      RAISE EXCEPTION 'Message is too long (2000 characters maximum).';
    END IF;
    SELECT * INTO terms FROM public.app_booking_terms(NEW.mentor_id, NEW.student_id, NEW.id, NEW.requested_duration_minutes);
    IF NOT terms.available THEN
      RAISE EXCEPTION 'This mentor is not accepting requests.';
    END IF;
    IF terms.own_profile THEN
      RAISE EXCEPTION 'You cannot book a session with yourself.';
    END IF;
    IF terms.is_paid AND terms.amount IS NULL THEN
      RAISE EXCEPTION 'This mentor does not offer that session length.';
    END IF;

    NEW.status                     := 'pending';
    NEW.payment_status             := 'not_required';
    NEW.amount_due                 := NULL;
    NEW.is_free_intro              := false;
    NEW.razorpay_order_id          := NULL;
    NEW.razorpay_payment_id        := NULL;
    NEW.meet_link                  := NULL;
    NEW.confirmed_date             := NULL;
    NEW.confirmed_time             := NULL;
    NEW.confirmed_duration_minutes := NULL;
    NEW.platform_fee               := NULL;
    NEW.mentor_payout              := NULL;
    NEW.payout_reference           := NULL;
    NEW.payout_paid_at             := NULL;
    NEW.payment_due_at             := NULL;
    NEW.student_outcome            := NULL;
    NEW.mentor_outcome             := NULL;
    NEW.needs_review               := false;
    NEW.reminder_sent              := false;
    NEW.reminder_24h_sent          := false;
    NEW.feedback_requested_at      := NULL;
    NEW.last_reminded_at           := NULL;
    NEW.created_at                 := now();
    NEW.updated_at                 := now();
    NEW.expires_at                 := now() + interval '48 hours';
    RETURN NEW;
  END IF;

  -- UPDATE: only the mentor gets this far (see policies). Start from the stored
  -- row and apply only the changes a mentor may make; anything else is dropped.
  req := NEW;
  NEW := OLD;
  NEW.updated_at := now();

  IF req.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'pending' AND req.status IN ('accepted', 'declined') THEN
      IF OLD.expires_at < now() THEN
        RAISE EXCEPTION 'This request has expired.';
      END IF;
      NEW.status := req.status;
      IF req.status = 'accepted' THEN
        NEW.expires_at := now() + interval '7 days'; -- time to agree on a slot
      END IF;
    ELSIF OLD.status = 'accepted' AND req.status IN ('declined', 'time_confirmed') THEN
      NEW.status := req.status;
    ELSE
      RAISE EXCEPTION 'A session cannot go from "%" to "%".', OLD.status, req.status;
    END IF;
  END IF;

  IF NEW.status = 'time_confirmed' AND (
       OLD.status <> 'time_confirmed'
       OR req.confirmed_date IS DISTINCT FROM OLD.confirmed_date
       OR req.confirmed_time IS DISTINCT FROM OLD.confirmed_time) THEN
    IF req.confirmed_date IS NULL OR req.confirmed_time IS NULL THEN
      RAISE EXCEPTION 'Choose a date and time for the session.';
    END IF;
    start_at := public.app_ist_timestamp(req.confirmed_date::text, req.confirmed_time::text);
    IF start_at <= now() THEN
      RAISE EXCEPTION 'That date and time has already passed. Please choose a future time.';
    END IF;
    IF start_at > now() + interval '1 year' THEN
      RAISE EXCEPTION 'Please choose a date within the next year.';
    END IF;

    NEW.confirmed_date        := req.confirmed_date;
    NEW.confirmed_time        := req.confirmed_time;
    NEW.reminder_sent         := false;
    NEW.reminder_24h_sent     := false;
    NEW.feedback_requested_at := NULL;
    NEW.student_outcome       := NULL;
    NEW.mentor_outcome        := NULL;
    NEW.needs_review          := false;

    IF OLD.status <> 'time_confirmed' THEN
      mins := coalesce(OLD.requested_duration_minutes, req.confirmed_duration_minutes, 30);
      SELECT * INTO terms FROM public.app_booking_terms(OLD.mentor_id, OLD.student_id, OLD.id, mins);
      IF terms.is_paid AND terms.amount IS NULL THEN
        RAISE EXCEPTION 'No price is set for a % minute session. Please contact support.', mins;
      END IF;
      NEW.confirmed_duration_minutes := mins;
      NEW.payment_status             := terms.payment_status;
      NEW.amount_due                 := terms.amount;
      NEW.is_free_intro              := terms.is_free_intro;
    END IF;
    -- The slot is held for the student for a day, or until it starts.
    NEW.payment_due_at := CASE WHEN NEW.payment_status = 'pending'
                               THEN least(now() + interval '24 hours', start_at) END;
  END IF;

  IF req.meet_link IS DISTINCT FROM OLD.meet_link THEN
    IF NEW.status <> 'time_confirmed' THEN
      RAISE EXCEPTION 'Confirm the session time before adding a link.';
    END IF;
    IF NEW.payment_status NOT IN ('paid', 'not_required') THEN
      RAISE EXCEPTION 'The link can be added once the student has paid.';
    END IF;
    IF req.meet_link !~* '^https://[^\s<>"]+$' OR length(req.meet_link) > 500 THEN
      RAISE EXCEPTION 'Please use a valid https:// meeting link.';
    END IF;
    NEW.meet_link := req.meet_link;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS a_guard_booking_requests ON public.booking_requests;
CREATE TRIGGER a_guard_booking_requests BEFORE INSERT OR UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.guard_booking_requests();

-- -----------------------------------------------------------------------------
-- 6. chat_messages: no forged system notices, no editing, server-side limit
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_chat_messages()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  req          public.chat_messages%ROWTYPE;
  b_status     text;
  marker_at    timestamptz;
  used         int;
  allowed      int := 10;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Only the recipient may change anything, and only by reading the message.
    req := NEW;
    NEW := OLD;
    IF OLD.sender_id <> auth.uid() AND req.read_at IS NOT NULL THEN
      NEW.read_at := coalesce(OLD.read_at, now());
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.is_system THEN
    RAISE EXCEPTION 'System messages cannot be sent by users.';
  END IF;
  IF btrim(coalesce(NEW.message, '')) = '' OR length(NEW.message) > 2000 THEN
    RAISE EXCEPTION 'Messages must be between 1 and 2000 characters.';
  END IF;
  NEW.sender_id  := auth.uid();
  NEW.read_at    := NULL;
  NEW.created_at := now();

  SELECT status INTO b_status FROM public.booking_requests WHERE id = NEW.booking_request_id;
  IF b_status IS NULL OR b_status NOT IN ('accepted', 'time_confirmed') THEN
    RAISE EXCEPTION 'This conversation is closed.';
  END IF;

  -- 10 messages to agree a time, then a fresh 10 once it is confirmed. Bookings
  -- confirmed before the marker existed have a total of 20.
  IF b_status = 'time_confirmed' THEN
    SELECT max(created_at) INTO marker_at FROM public.chat_messages
    WHERE booking_request_id = NEW.booking_request_id AND is_system
      AND message LIKE 'Session time confirmed%';
    IF marker_at IS NULL THEN allowed := 20; END IF;
  END IF;
  SELECT count(*) INTO used FROM public.chat_messages
  WHERE booking_request_id = NEW.booking_request_id AND NOT coalesce(is_system, false)
    AND created_at > coalesce(marker_at, '-infinity');
  IF used >= allowed THEN
    RAISE EXCEPTION 'You have reached the message limit for this conversation.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS a_guard_chat_messages ON public.chat_messages;
CREATE TRIGGER a_guard_chat_messages BEFORE INSERT OR UPDATE ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.guard_chat_messages();

-- -----------------------------------------------------------------------------
-- 7. session_registrations: who pays and who is NIT is decided here
-- -----------------------------------------------------------------------------
-- Keep the domain list in sync with src/lib/nitEmail.ts.
CREATE OR REPLACE FUNCTION public.app_registration_terms(
  p_session_id uuid, OUT email text, OUT is_nit boolean, OUT is_free boolean, OUT problem text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  s     public.workshop_sessions%ROWTYPE;
  taken int;
BEGIN
  SELECT lower(btrim(u.email)) INTO email FROM auth.users u WHERE u.id = auth.uid();
  is_nit := coalesce(email ~ '@([a-z0-9-]+\.)*nitrr\.ac\.in$', false);

  -- Locked so that two people cannot both take the last seat.
  SELECT * INTO s FROM public.workshop_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN problem := 'Session not found.'; RETURN; END IF;
  is_free := s.access_type = 'free_for_all' OR (s.access_type = 'nit_free_others_paid' AND is_nit);

  IF s.status NOT IN ('upcoming', 'live') OR
     public.app_ist_timestamp(s.session_date::text, s.start_time::text)
       + make_interval(mins => s.duration_minutes) < now() THEN
    problem := 'Registration for this session is closed.';
    RETURN;
  END IF;
  IF s.capacity IS NOT NULL THEN
    SELECT count(*) INTO taken FROM public.session_registrations WHERE session_id = p_session_id;
    IF taken >= s.capacity THEN problem := 'This session is full.'; END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_session_registrations()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  req   public.session_registrations%ROWTYPE;
  terms record;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.app_is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    req := NEW;
    NEW := OLD;
    NEW.phone := req.phone;
    NEW.question_for_speaker := req.question_for_speaker;
    RETURN NEW;
  END IF;

  SELECT * INTO terms FROM public.app_registration_terms(NEW.session_id);
  IF terms.problem IS NOT NULL THEN
    RAISE EXCEPTION '%', terms.problem;
  END IF;
  NEW.user_id             := auth.uid();
  NEW.email               := terms.email;
  NEW.is_nit_verified     := terms.is_nit;
  NEW.payment_status      := CASE WHEN terms.is_free THEN 'not_required' ELSE 'pending' END;
  NEW.amount_paid         := 0;
  NEW.razorpay_order_id   := NULL;
  NEW.razorpay_payment_id := NULL;
  NEW.reminder_sent       := false;
  NEW.start_mail_sent     := false;
  RETURN NEW;
END;
$$;

ALTER TABLE public.session_registrations ADD COLUMN IF NOT EXISTS razorpay_order_id text;
DROP TRIGGER IF EXISTS a_guard_session_registrations ON public.session_registrations;
CREATE TRIGGER a_guard_session_registrations BEFORE INSERT OR UPDATE ON public.session_registrations
FOR EACH ROW EXECUTE FUNCTION public.guard_session_registrations();

-- Seat counts without exposing who registered.
CREATE OR REPLACE FUNCTION public.workshop_registration_counts()
RETURNS TABLE (session_id uuid, registered bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT r.session_id, count(*) FROM public.session_registrations r GROUP BY r.session_id $$;

-- Links to live rooms must not be readable by people who have not paid, so the
-- column is withheld from the API. A column added to this table later needs its
-- own GRANT SELECT (column).
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'workshop_sessions' AND column_name <> 'meet_link';
  REVOKE SELECT ON public.workshop_sessions FROM PUBLIC, anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.workshop_sessions TO anon, authenticated', cols);
END $$;

CREATE OR REPLACE FUNCTION public.admin_get_workshop_links()
RETURNS TABLE (id uuid, meet_link text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.app_is_admin() THEN RAISE EXCEPTION 'Not authorised' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT s.id, s.meet_link FROM public.workshop_sessions s;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Public mentor directory: chosen columns only, approved mentors only
-- -----------------------------------------------------------------------------
-- The view runs with its owner's rights, so visitors never need access to the
-- mentors table, which holds phone numbers, birth dates, ID scans and bank data.
DROP VIEW IF EXISTS public.mentors_public;
CREATE VIEW public.mentors_public WITH (security_barrier = true) AS
SELECT id, user_id, is_paid, full_name, profile_photo_url, college_name, branch,
       graduation_year, exam_category, exam_branch, current_organization,
       years_of_experience, ca_stage, upsc_stage, target_exam, target_college,
       other_exam, bio, pricing, verified, areas_of_expertise, languages_known,
       free_intro_session, rating, city, is_online, last_online_at,
       availability_time, achievements, goals, mentor_tag, mentor_tag_other,
       expertise_other, session_durations, top_achievement, journey_tags,
       help_statement, milestones, is_archived
FROM public.mentors
WHERE application_status = 'approved' AND verified = true;
REVOKE ALL ON public.mentors_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mentors_public TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.app_can_vote(p_poll_id uuid, p_option_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.polls p
    JOIN public.poll_options o ON o.poll_id = p.id AND o.id = p_option_id
    WHERE p.id = p_poll_id AND p.status = 'active' AND (p.closes_at IS NULL OR p.closes_at > now())
      AND (NOT coalesce(p.nit_only, false) OR EXISTS (
        SELECT 1 FROM auth.users u WHERE u.id = auth.uid()
          AND lower(btrim(u.email)) ~ '@([a-z0-9-]+\.)*nitrr\.ac\.in$'))
  )
$$;

-- -----------------------------------------------------------------------------
-- 9. Row access. RESTRICTIVE policies narrow any policy that already exists.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r       record;
  had_rls boolean;
  clause  text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('mentors',                'SELECT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('mentors',                'INSERT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('mentors',                'UPDATE', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('mentors',                'DELETE', 'public.app_is_admin()'),
      ('booking_requests',       'SELECT', 'student_id = auth.uid() OR public.app_owns_mentor(mentor_id) OR public.app_is_admin()'),
      ('booking_requests',       'INSERT', 'student_id = auth.uid() OR public.app_is_admin()'),
      ('booking_requests',       'UPDATE', 'public.app_owns_mentor(mentor_id) OR public.app_is_admin()'),
      ('booking_requests',       'DELETE', 'public.app_is_admin()'),
      ('chat_messages',          'SELECT', 'public.app_is_participant(booking_request_id) OR public.app_is_admin()'),
      ('chat_messages',          'INSERT', 'sender_id = auth.uid() AND public.app_is_participant(booking_request_id)'),
      ('chat_messages',          'UPDATE', 'public.app_is_participant(booking_request_id)'),
      ('chat_messages',          'DELETE', 'public.app_is_admin()'),
      ('session_reports',        'SELECT', 'reported_by = auth.uid() OR public.app_is_admin()'),
      ('session_reports',        'INSERT', 'reported_by = auth.uid() AND status = ''open'' AND public.app_is_participant(booking_request_id)'),
      ('session_reports',        'UPDATE', 'public.app_is_admin()'),
      ('session_reports',        'DELETE', 'public.app_is_admin()'),
      ('session_ratings',        'INSERT', 'false'), -- only through submit_session_rating()
      ('session_registrations',  'SELECT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('session_registrations',  'INSERT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('session_registrations',  'UPDATE', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('session_registrations',  'DELETE', '(user_id = auth.uid() AND payment_status <> ''paid'') OR public.app_is_admin()'),
      ('student_profiles',       'SELECT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('student_profiles',       'INSERT', 'user_id = auth.uid()'),
      ('student_profiles',       'UPDATE', 'user_id = auth.uid()'),
      ('student_profiles',       'DELETE', 'user_id = auth.uid()'),
      ('mentor_payout_settings', 'SELECT', 'public.app_is_admin()'),
      ('mentor_payout_settings', 'INSERT', 'public.app_is_admin()'),
      ('mentor_payout_settings', 'UPDATE', 'public.app_is_admin()'),
      ('mentor_payout_settings', 'DELETE', 'public.app_is_admin()'),
      ('admins',                 'SELECT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('admins',                 'INSERT', 'false'), -- admins are added in the SQL editor
      ('admins',                 'UPDATE', 'false'),
      ('admins',                 'DELETE', 'false'),
      ('topic_suggestions',      'SELECT', 'user_id = auth.uid() OR public.app_is_admin()'),
      ('topic_suggestions',      'INSERT', 'user_id = auth.uid() AND status = ''new'''),
      ('topic_suggestions',      'UPDATE', 'public.app_is_admin()'),
      ('topic_suggestions',      'DELETE', 'public.app_is_admin()'),
      ('speakers',               'SELECT', 'is_published OR public.app_is_admin()'),
      ('speakers',               'INSERT', 'public.app_is_admin()'),
      ('speakers',               'UPDATE', 'public.app_is_admin()'),
      ('speakers',               'DELETE', 'public.app_is_admin()'),
      ('workshop_sessions',      'SELECT', 'true'),
      ('workshop_sessions',      'INSERT', 'public.app_is_admin()'),
      ('workshop_sessions',      'UPDATE', 'public.app_is_admin()'),
      ('workshop_sessions',      'DELETE', 'public.app_is_admin()'),
      ('polls',                  'SELECT', 'status IN (''active'', ''closed'') OR public.app_is_admin()'),
      ('polls',                  'INSERT', 'public.app_is_admin()'),
      ('polls',                  'UPDATE', 'public.app_is_admin()'),
      ('polls',                  'DELETE', 'public.app_is_admin()'),
      ('poll_options',           'SELECT', 'true'),
      ('poll_options',           'INSERT', 'public.app_is_admin()'),
      ('poll_options',           'UPDATE', 'public.app_is_admin()'),
      ('poll_options',           'DELETE', 'public.app_is_admin()'),
      ('poll_votes',             'SELECT', 'true'),
      ('poll_votes',             'INSERT', 'user_id = auth.uid() AND public.app_can_vote(poll_id, option_id)'),
      ('poll_votes',             'UPDATE', 'user_id = auth.uid() AND public.app_can_vote(poll_id, option_id)'),
      ('poll_votes',             'DELETE', 'user_id = auth.uid() OR public.app_is_admin()')
    ) AS t(tbl, cmd, cond)
    ORDER BY tbl
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN
      RAISE WARNING 'Table public.% does not exist, skipped', r.tbl;
      CONTINUE;
    END IF;
    clause := CASE r.cmd
      WHEN 'INSERT' THEN format('WITH CHECK (%s)', r.cond)
      WHEN 'UPDATE' THEN format('USING (%1$s) WITH CHECK (%1$s)', r.cond)
      ELSE format('USING (%s)', r.cond) END;

    -- A table that had RLS switched off has no working policies of its own, so
    -- it also needs one that allows access.
    SELECT relrowsecurity AND NOT EXISTS (
             SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public'
               AND p.tablename = r.tbl AND p.policyname LIKE 'app\_allow\_%')
      INTO had_rls FROM pg_class WHERE oid = ('public.' || r.tbl)::regclass;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'app_limit_' || lower(r.cmd), r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO anon, authenticated %s',
                   'app_limit_' || lower(r.cmd), r.tbl, r.cmd, clause);
    IF NOT had_rls THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'app_allow_' || lower(r.cmd), r.tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO anon, authenticated %s',
                     'app_allow_' || lower(r.cmd), r.tbl, r.cmd, clause);
    END IF;
  END LOOP;

  FOR r IN SELECT DISTINCT tablename FROM pg_policies
           WHERE schemaname = 'public' AND policyname LIKE 'app\_limit\_%' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;

-- A rating may be reworded, but not moved to another mentor or session.
REVOKE UPDATE ON public.session_ratings FROM PUBLIC, anon, authenticated;
GRANT UPDATE (rating, review) ON public.session_ratings TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. AI usage limits, counted where the user cannot reset them
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.ai_usage (
  user_id uuid NOT NULL,
  feature text NOT NULL,
  day     date NOT NULL DEFAULT current_date,
  used    int  NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, feature, day)
);

CREATE OR REPLACE FUNCTION public.consume_ai_quota(p_user_id uuid, p_feature text, p_limit int)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  INSERT INTO private.ai_usage AS u (user_id, feature) VALUES (p_user_id, p_feature)
  ON CONFLICT (user_id, feature, day) DO UPDATE SET used = u.used + 1
  RETURNING u.used <= p_limit
$$;
REVOKE ALL ON FUNCTION public.consume_ai_quota(uuid, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(uuid, text, int) TO service_role;

-- Replaced by the above. Users could update or delete their own rows here.
DO $$ BEGIN
  IF to_regclass('public.chat_usage') IS NOT NULL THEN
    ALTER TABLE public.chat_usage ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.chat_usage FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 11. Uploaded identity documents
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  UPDATE storage.buckets SET public = false
  WHERE id IN ('government-ids', 'student-ids', 'achievement-proofs');
  UPDATE storage.buckets
  SET file_size_limit = least(coalesce(file_size_limit, 10485760), 10485760),
      allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf']
  WHERE id IN ('government-ids', 'student-ids', 'achievement-proofs');
  -- No SVG: it can carry scripts.
  UPDATE storage.buckets
  SET file_size_limit = least(coalesce(file_size_limit, 10485760), 10485760),
      allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/heic','image/heif']
  WHERE id = 'profile-photos';

  DROP POLICY IF EXISTS app_private_docs_limit ON storage.objects;
  CREATE POLICY app_private_docs_limit ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated
    USING (bucket_id NOT IN ('government-ids', 'student-ids', 'achievement-proofs')
           OR owner_id = auth.uid()::text OR public.app_is_admin());
  DROP POLICY IF EXISTS app_private_docs_read ON storage.objects;
  CREATE POLICY app_private_docs_read ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id IN ('government-ids', 'student-ids', 'achievement-proofs')
           AND (owner_id = auth.uid()::text OR public.app_is_admin()));
  DROP POLICY IF EXISTS app_upload_limit ON storage.objects;
  CREATE POLICY app_upload_limit ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
    WITH CHECK (auth.uid() IS NOT NULL);
  DROP POLICY IF EXISTS app_update_limit ON storage.objects;
  CREATE POLICY app_update_limit ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
    USING (owner_id = auth.uid()::text OR public.app_is_admin());
  DROP POLICY IF EXISTS app_delete_limit ON storage.objects;
  CREATE POLICY app_delete_limit ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
    USING (owner_id = auth.uid()::text OR public.app_is_admin());
EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN
  RAISE WARNING 'STORAGE NOT SECURED (%). Make government-ids, student-ids and achievement-proofs private in the dashboard.', SQLERRM;
END $$;

-- -----------------------------------------------------------------------------
-- 12. Functions the public API must not be able to run
-- -----------------------------------------------------------------------------
-- Postgres lets everyone execute new functions, and Supabase exposes them as
-- /rpc endpoints. That includes the hand-made admin functions, whose code is not
-- in this repository; the next migration provides replacements that check for an admin.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      'complete_past_sessions', 'send_session_reminders', 'auto_offline_inactive_mentors',
      'get_admin_booking_requests', 'get_admin_followups', 'mark_request_reminded', 'admin_find_user_by_email')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.app_booking_terms(uuid, uuid, uuid, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_registration_terms(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_workshop_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_booking_terms(uuid, uuid, uuid, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_registration_terms(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_workshop_links() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_is_admin(), public.app_owns_mentor(uuid),
  public.app_is_participant(uuid), public.app_can_vote(uuid, uuid), public.workshop_registration_counts() TO anon, authenticated;

COMMIT;
