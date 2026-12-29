-- =============================================================================
-- Session outcomes, reminders, admin actions, clean-up and the video library
-- Run after 20261227000100_security_hardening.sql. Idempotent, one transaction.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Email, sent by the database with a secret the public does not have
-- -----------------------------------------------------------------------------
-- One row per email already sent, so nothing is delivered twice. Written by the
-- send-email function.
CREATE TABLE IF NOT EXISTS public.email_log (
  key     text PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.email_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.email_log TO service_role;

CREATE OR REPLACE FUNCTION private.send_email(p_body jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM net.http_post(
    url     := private.setting('functions_url') || '/send-email',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-internal-secret', private.setting('internal_secret')),
    body    := p_body
  );
EXCEPTION WHEN OTHERS THEN
  -- An email problem must never undo an approval or a payment.
  RAISE WARNING 'Email not queued: %', SQLERRM;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_mentor_approved()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.application_status = 'approved' AND NEW.verified
     AND NOT (coalesce(OLD.application_status, '') = 'approved' AND coalesce(OLD.verified, false)) THEN
    PERFORM private.send_email(jsonb_build_object('type', 'mentor_approved', 'mentorId', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_mentor_approved ON public.mentors;
CREATE TRIGGER on_mentor_approved AFTER UPDATE ON public.mentors
FOR EACH ROW EXECUTE FUNCTION public.handle_mentor_approved();

CREATE OR REPLACE FUNCTION public.handle_payment_success()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
    PERFORM private.send_email(jsonb_build_object('type', 'payment_success', 'bookingId', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_payment_success ON public.booking_requests;
CREATE TRIGGER on_payment_success AFTER UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.handle_payment_success();

-- -----------------------------------------------------------------------------
-- 2. Notices in the chat, written by the database instead of the browser
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.post_schedule_notice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  slot   text;
  notice text;
BEGIN
  IF NEW.status <> 'time_confirmed' OR (
       OLD.status = 'time_confirmed'
       AND NEW.confirmed_date IS NOT DISTINCT FROM OLD.confirmed_date
       AND NEW.confirmed_time IS NOT DISTINCT FROM OLD.confirmed_time) THEN
    RETURN NEW;
  END IF;
  slot := to_char((NEW.confirmed_date::text || ' ' || NEW.confirmed_time::text)::timestamp,
                  'FMDD Mon YYYY "at" HH12:MI AM') || ' IST';
  IF OLD.status = 'accepted' THEN
    -- guard_chat_messages looks for this opening to start the fresh allowance.
    notice := 'Session time confirmed for ' || slot || '. You can send up to 10 more messages here if you need to sort out joining.';
  ELSIF OLD.status = 'time_confirmed' THEN
    notice := 'Session rescheduled to ' || slot || '.';
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO public.chat_messages (booking_request_id, sender_id, message, is_system)
  VALUES (NEW.id, coalesce(auth.uid(), NEW.student_id), notice, true);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS post_schedule_notice ON public.booking_requests;
CREATE TRIGGER post_schedule_notice AFTER UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.post_schedule_notice();

-- -----------------------------------------------------------------------------
-- 3. Did the session happen? The people who were there say so.
-- -----------------------------------------------------------------------------
--   student says it happened            -> completed (unless the mentor disagrees)
--   only the mentor says so, free       -> completed
--   only the mentor says so, paid       -> waits, because completion releases the payout
--   someone says it did not, free       -> not_held
--   someone says it did not, paid       -> admin review, a refund may be due
--   the two disagree                    -> admin review
CREATE OR REPLACE FUNCTION private.settle_booking(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  b      public.booking_requests%ROWTYPE;
  paid   boolean;
  result text := 'time_confirmed';
  review boolean := false;
BEGIN
  SELECT * INTO b FROM public.booking_requests WHERE id = p_id FOR UPDATE;
  paid := b.payment_status = 'paid';

  IF b.student_outcome = 'happened' AND b.mentor_outcome IS DISTINCT FROM 'not_happened' THEN
    result := 'completed';
  ELSIF b.mentor_outcome = 'happened' AND b.student_outcome IS NULL THEN
    result := CASE WHEN paid THEN 'time_confirmed' ELSE 'completed' END;
  ELSIF b.student_outcome IS DISTINCT FROM 'happened' AND b.mentor_outcome IS DISTINCT FROM 'happened'
        AND NOT paid THEN
    result := 'not_held';
  ELSE
    review := true;
  END IF;

  UPDATE public.booking_requests
  SET status = result, needs_review = review, updated_at = now() WHERE id = p_id;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_session_outcome(p_booking_id uuid, p_happened boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  b       public.booking_requests%ROWTYPE;
  as_student boolean;
  answer  text := CASE WHEN p_happened THEN 'happened' ELSE 'not_happened' END;
BEGIN
  IF p_happened IS NULL THEN RAISE EXCEPTION 'An answer is required.'; END IF;
  SELECT * INTO b FROM public.booking_requests WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL
     OR NOT (b.student_id = auth.uid() OR public.app_owns_mentor(b.mentor_id)) THEN
    RAISE EXCEPTION 'Session not found.' USING ERRCODE = '42501';
  END IF;
  as_student := b.student_id = auth.uid();

  IF b.status NOT IN ('time_confirmed', 'completed', 'not_held') OR b.confirmed_date IS NULL
     OR b.payment_status NOT IN ('paid', 'not_required') THEN
    RAISE EXCEPTION 'This session is not confirmed.';
  END IF;
  IF public.app_ist_timestamp(b.confirmed_date::text, b.confirmed_time::text) > now() THEN
    RAISE EXCEPTION 'You can answer once the session has started.';
  END IF;
  -- Finished before answers were collected, settled by an admin, or already paid out.
  IF (b.status <> 'time_confirmed' AND b.student_outcome IS NULL AND b.mentor_outcome IS NULL)
     OR b.payout_status = 'paid' THEN
    RAISE EXCEPTION 'This session is already settled. Please contact support.';
  END IF;
  IF as_student AND NOT p_happened
     AND EXISTS (SELECT 1 FROM public.session_ratings WHERE booking_request_id = b.id) THEN
    RAISE EXCEPTION 'You have already rated this session.';
  END IF;

  IF as_student THEN
    UPDATE public.booking_requests SET student_outcome = answer WHERE id = b.id;
  ELSE
    UPDATE public.booking_requests SET mentor_outcome = answer WHERE id = b.id;
  END IF;
  RETURN private.settle_booking(b.id);
END;
$$;

-- Rating a session also confirms it, so the student has one thing to do, not two.
CREATE OR REPLACE FUNCTION public.submit_session_rating(p_booking_id uuid, p_rating int, p_review text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE b public.booking_requests%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.booking_requests WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR b.student_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Session not found.' USING ERRCODE = '42501';
  END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Choose between 1 and 5 stars.';
  END IF;
  IF length(p_review) > 2000 THEN
    RAISE EXCEPTION 'Review is too long (2000 characters maximum).';
  END IF;
  IF b.status = 'time_confirmed' OR (b.status = 'completed' AND b.student_outcome IS NULL AND b.mentor_outcome IS NOT NULL
                                     AND b.payout_status IS DISTINCT FROM 'paid') THEN
    PERFORM public.confirm_session_outcome(p_booking_id, true);
  ELSIF b.status <> 'completed' THEN
    RAISE EXCEPTION 'Only sessions that took place can be rated.';
  END IF;
  -- The mentor comes from the booking, never from the caller.
  INSERT INTO public.session_ratings (booking_request_id, mentor_id, rated_by, rating, review)
  VALUES (b.id, b.mentor_id, b.student_id, p_rating, nullif(btrim(p_review), ''))
  ON CONFLICT (booking_request_id, rated_by) DO NOTHING;
  RETURN (SELECT status FROM public.booking_requests WHERE id = b.id);
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Scheduled work, every 10 minutes
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_session_maintenance()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  b        record;
  start_at timestamptz;
  end_at   timestamptz;
BEGIN
  FOR b IN
    SELECT * FROM public.booking_requests
    WHERE status = 'time_confirmed' AND payment_status IN ('paid', 'not_required')
      AND confirmed_date IS NOT NULL AND confirmed_time IS NOT NULL
      AND feedback_requested_at IS NULL
    FOR UPDATE SKIP LOCKED
  LOOP
    start_at := public.app_ist_timestamp(b.confirmed_date::text, b.confirmed_time::text);
    end_at   := start_at + make_interval(mins => coalesce(b.confirmed_duration_minutes, 30));

    IF now() >= end_at THEN
      UPDATE public.booking_requests SET feedback_requested_at = now() WHERE id = b.id;
      -- Sessions from long before this feature stay quiet.
      IF end_at > now() - interval '3 days' THEN
        PERFORM private.send_email(jsonb_build_object('type', 'session_feedback', 'bookingId', b.id));
      END IF;
    ELSIF start_at > now() AND start_at <= now() + interval '40 minutes' THEN
      IF NOT coalesce(b.reminder_sent, false) THEN
        UPDATE public.booking_requests SET reminder_sent = true, reminder_24h_sent = true WHERE id = b.id;
        PERFORM private.send_email(jsonb_build_object('type', 'session_reminder', 'bookingId', b.id));
      END IF;
    ELSIF start_at > now() + interval '2 hours' AND start_at <= now() + interval '24 hours' THEN
      IF NOT b.reminder_24h_sent THEN
        UPDATE public.booking_requests SET reminder_24h_sent = true WHERE id = b.id;
        PERFORM private.send_email(jsonb_build_object('type', 'session_reminder_day', 'bookingId', b.id));
      END IF;
    END IF;
  END LOOP;

  UPDATE public.booking_requests SET status = 'expired', updated_at = now()
  WHERE status IN ('pending', 'accepted') AND expires_at < now();

  -- Confirmed but not paid in time: release the mentor's slot.
  FOR b IN
    UPDATE public.booking_requests SET status = 'expired', updated_at = now()
    WHERE status = 'time_confirmed' AND payment_status = 'pending' AND payment_due_at < now()
    RETURNING id
  LOOP
    PERFORM private.send_email(jsonb_build_object('type', 'payment_expired', 'bookingId', b.id));
  END LOOP;
END;
$$;

-- Accepted requests used to expire 48 hours after they were sent. Give recent
-- ones time to agree on a slot before the job above closes them.
UPDATE public.booking_requests SET expires_at = greatest(expires_at, now() + interval '3 days')
WHERE status = 'accepted' AND created_at > now() - interval '14 days';

-- session-completion-job marked every session completed once its time had passed.
SELECT cron.unschedule(jobid) FROM cron.job
WHERE jobname IN ('session-completion-job', 'session-reminders-job', 'session-maintenance-job');
SELECT cron.schedule('session-maintenance-job', '*/10 * * * *', $$ SELECT private.run_session_maintenance(); $$);

DROP FUNCTION IF EXISTS public.complete_past_sessions();
DROP FUNCTION IF EXISTS public.send_session_reminders();

-- A workshop cannot be announced for a time that has passed.
CREATE OR REPLACE FUNCTION public.guard_workshop_schedule()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'upcoming'
     AND (TG_OP = 'INSERT' OR (NEW.session_date, NEW.start_time) IS DISTINCT FROM (OLD.session_date, OLD.start_time))
     AND public.app_ist_timestamp(NEW.session_date::text, NEW.start_time::text) <= now() THEN
    RAISE EXCEPTION 'That date and time has already passed. Please choose a future time.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_workshop_schedule ON public.workshop_sessions;
CREATE TRIGGER guard_workshop_schedule BEFORE INSERT OR UPDATE ON public.workshop_sessions
FOR EACH ROW EXECUTE FUNCTION public.guard_workshop_schedule();

-- -----------------------------------------------------------------------------
-- 5. Admin actions. Each one checks for an admin itself.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.require_admin()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'Not authorised' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_mentor(p_mentor_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  IF p_approve IS NULL THEN RAISE EXCEPTION 'A decision is required.'; END IF;
  IF NOT p_approve AND btrim(coalesce(p_note, '')) = '' THEN
    RAISE EXCEPTION 'Tell the applicant why, so they can fix it and reapply.';
  END IF;
  UPDATE public.mentors SET
    application_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    verified    = p_approve,
    is_archived = false,
    review_note = nullif(btrim(p_note), ''),
    reviewed_at = now(),
    reviewed_by = auth.uid()
  WHERE id = p_mentor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found.'; END IF;
  -- Approval is announced by the on_mentor_approved trigger.
  IF NOT p_approve THEN
    PERFORM private.send_email(jsonb_build_object('type', 'mentor_rejected', 'mentorId', p_mentor_id));
  END IF;
END;
$$;

-- Hides a mentor from the directory. Reversible, and past sessions are kept.
CREATE OR REPLACE FUNCTION public.admin_set_mentor_archived(p_mentor_id uuid, p_archived boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  UPDATE public.mentors SET is_archived = p_archived,
    is_online = CASE WHEN p_archived THEN false ELSE is_online END
  WHERE id = p_mentor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Mentor not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_inactive_mentors(p_days int DEFAULT 60)
RETURNS TABLE (mentor_id uuid, full_name text, profile_photo_url text, last_active_at timestamptz,
               open_bookings bigint, completed_sessions bigint, is_archived boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  RETURN QUERY
  SELECT * FROM (
    SELECT m.id, m.full_name::text, m.profile_photo_url::text,
      greatest(m.last_online_at, m.profile_updated_at, m.reviewed_at, u.last_sign_in_at, u.created_at,
        (SELECT max(c.created_at) FROM public.chat_messages c WHERE c.sender_id = m.user_id)) AS active_at,
      (SELECT count(*) FROM public.booking_requests b WHERE b.mentor_id = m.id AND b.status IN ('pending', 'accepted', 'time_confirmed')),
      (SELECT count(*) FROM public.booking_requests b WHERE b.mentor_id = m.id AND b.status = 'completed'),
      m.is_archived
    FROM public.mentors m LEFT JOIN auth.users u ON u.id = m.user_id
    WHERE m.application_status = 'approved'
  ) x
  WHERE x.is_archived OR x.active_at IS NULL OR x.active_at < now() - make_interval(days => p_days)
  ORDER BY x.is_archived, x.active_at NULLS FIRST;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_bookings()
RETURNS TABLE (
  id uuid, created_at timestamptz, updated_at timestamptz, expires_at timestamptz, status text,
  initial_message text, confirmed_date text, confirmed_time text, confirmed_duration_minutes int,
  requested_duration_minutes int, payment_status text, amount_due numeric, student_outcome text,
  mentor_outcome text, needs_review boolean, mentor_id uuid, mentor_name text, mentor_photo text,
  student_id uuid, student_name text, student_email text, student_phone text, removable boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  RETURN QUERY
  SELECT b.id, b.created_at, b.updated_at, b.expires_at, b.status, b.initial_message,
    b.confirmed_date::text, b.confirmed_time::text, b.confirmed_duration_minutes::int, b.requested_duration_minutes::int,
    b.payment_status, b.amount_due::numeric, b.student_outcome, b.mentor_outcome, b.needs_review,
    b.mentor_id, m.full_name::text, m.profile_photo_url::text,
    b.student_id, coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1))::text,
    u.email::text, sp.phone::text, private.booking_is_removable(b)
  FROM public.booking_requests b
  LEFT JOIN public.mentors m ON m.id = b.mentor_id
  LEFT JOIN auth.users u ON u.id = b.student_id
  LEFT JOIN public.student_profiles sp ON sp.user_id = b.student_id
  ORDER BY b.created_at DESC;
END;
$$;

-- Unfinished and over. Anything with money, a rating or a report is kept.
CREATE OR REPLACE FUNCTION private.booking_is_removable(b public.booking_requests)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(b.payment_status, 'not_required') IN ('not_required', 'pending')
    AND b.razorpay_payment_id IS NULL
    AND (b.status IN ('declined', 'expired', 'not_held')
      OR (b.status IN ('pending', 'accepted') AND b.expires_at < now())
      OR (b.status = 'time_confirmed'
          AND public.app_ist_timestamp(b.confirmed_date::text, b.confirmed_time::text) < now() - interval '14 days'))
    AND NOT EXISTS (SELECT 1 FROM public.session_ratings r WHERE r.booking_request_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM public.session_reports r WHERE r.booking_request_id = b.id)
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_bookings(p_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  ok uuid[];
BEGIN
  PERFORM private.require_admin();
  PERFORM 1 FROM public.booking_requests WHERE id = ANY (p_ids) FOR UPDATE;
  SELECT coalesce(array_agg(b.id), '{}') INTO ok FROM public.booking_requests b
  WHERE b.id = ANY (p_ids) AND private.booking_is_removable(b);
  DELETE FROM public.chat_messages WHERE booking_request_id = ANY (ok);
  DELETE FROM public.booking_requests WHERE id = ANY (ok);
  RETURN cardinality(ok);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_booking(p_id uuid, p_resolution text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE b public.booking_requests%ROWTYPE;
BEGIN
  PERFORM private.require_admin();
  SELECT * INTO b FROM public.booking_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR b.status NOT IN ('time_confirmed', 'completed', 'not_held') THEN
    RAISE EXCEPTION 'Only confirmed sessions can be settled.';
  END IF;
  IF b.payout_status = 'paid' THEN
    RAISE EXCEPTION 'The mentor has already been paid for this session.';
  END IF;
  IF p_resolution = 'completed' THEN
    UPDATE public.booking_requests SET status = 'completed', needs_review = false,
      student_outcome = NULL, mentor_outcome = NULL, updated_at = now() WHERE id = p_id;
  ELSIF p_resolution = 'not_held' AND b.payment_status <> 'paid' THEN
    UPDATE public.booking_requests SET status = 'not_held', needs_review = false,
      student_outcome = NULL, mentor_outcome = NULL, updated_at = now() WHERE id = p_id;
  ELSIF p_resolution = 'refunded' AND b.payment_status = 'paid' THEN
    UPDATE public.booking_requests SET status = 'not_held', needs_review = false, payment_status = 'refunded',
      payout_status = 'not_applicable', student_outcome = NULL, mentor_outcome = NULL, updated_at = now() WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'That resolution does not fit this session.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_followups()
RETURNS TABLE (request_id uuid, student_name text, student_email text, mentor_name text,
               hours_waiting int, student_phone text, last_reminded timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  RETURN QUERY
  SELECT b.id, coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1))::text, u.email::text,
    m.full_name::text, (extract(epoch FROM now() - coalesce(b.updated_at, b.created_at)) / 3600)::int,
    sp.phone::text, b.last_reminded_at
  FROM public.booking_requests b
  LEFT JOIN public.mentors m ON m.id = b.mentor_id
  LEFT JOIN auth.users u ON u.id = b.student_id
  LEFT JOIN public.student_profiles sp ON sp.user_id = b.student_id
  WHERE b.status = 'accepted' AND coalesce(b.updated_at, b.created_at) < now() - interval '24 hours'
  ORDER BY coalesce(b.updated_at, b.created_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mark_reminded(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  UPDATE public.booking_requests SET last_reminded_at = now() WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_lookup_user_id(p_email text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  RETURN (SELECT id FROM auth.users WHERE lower(email) = lower(btrim(p_email)) LIMIT 1);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Videos in the resource library that do not belong to a workshop
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resource_videos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  url          text NOT NULL CHECK (url ~* '^https://[^\s<>"]+$'),
  description  text CHECK (length(description) <= 1000),
  speaker_name text CHECK (length(speaker_name) <= 200),
  is_published boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.resource_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resource_videos FROM anon, authenticated;
GRANT SELECT ON public.resource_videos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.resource_videos TO authenticated;
DROP POLICY IF EXISTS "Published videos are public" ON public.resource_videos;
CREATE POLICY "Published videos are public" ON public.resource_videos FOR SELECT
  USING (is_published OR public.app_is_admin());
DROP POLICY IF EXISTS "Admins manage videos" ON public.resource_videos;
CREATE POLICY "Admins manage videos" ON public.resource_videos FOR ALL TO authenticated
  USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());

-- -----------------------------------------------------------------------------
-- 7. Who may call what
-- -----------------------------------------------------------------------------
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      'confirm_session_outcome', 'submit_session_rating', 'admin_review_mentor', 'admin_set_mentor_archived',
      'admin_list_inactive_mentors', 'admin_list_bookings', 'admin_remove_bookings', 'admin_resolve_booking',
      'admin_list_followups', 'admin_mark_reminded', 'admin_lookup_user_id')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
