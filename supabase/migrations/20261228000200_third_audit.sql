-- =============================================================================
-- Run after 20261228000100. Idempotent, one transaction.
-- Deploy the website straight after: the previous one reads every column of a
-- booking, which this file no longer allows.
-- =============================================================================
BEGIN;

-- Student and mentor could both read our commission, the bank reference of the
-- payout and the payment IDs on their bookings. Only the columns their pages
-- show stay readable. A column added later needs its own GRANT SELECT (column).
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'booking_requests' AND column_name IN (
    'id', 'student_id', 'mentor_id', 'status', 'payment_status', 'initial_message', 'confirmed_date', 'confirmed_time',
    'confirmed_duration_minutes', 'requested_duration_minutes', 'amount_due', 'is_free_intro', 'meet_link', 'payment_due_at',
    'expires_at', 'created_at', 'updated_at', 'student_outcome', 'mentor_outcome', 'needs_review');
  REVOKE SELECT ON public.booking_requests FROM PUBLIC, anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.booking_requests TO authenticated', cols);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_payouts()
RETURNS TABLE (
  id uuid, student_id uuid, mentor_id uuid, status text, confirmed_date text, confirmed_time text,
  confirmed_duration_minutes int, amount_due numeric, payment_status text, platform_fee numeric, mentor_payout numeric,
  payout_status text, payout_reference text, payout_paid_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_admin();
  RETURN QUERY
  SELECT b.id, b.student_id, b.mentor_id, b.status, b.confirmed_date::text, b.confirmed_time::text,
    b.confirmed_duration_minutes::int, b.amount_due::numeric, b.payment_status, b.platform_fee::numeric, b.mentor_payout::numeric,
    b.payout_status, b.payout_reference, b.payout_paid_at, b.created_at
  FROM public.booking_requests b
  WHERE b.payment_status = 'paid' AND b.payout_status IN ('pending', 'paid')
  ORDER BY b.created_at DESC;
END;
$$;

-- The page used to set these columns itself, so two open tabs could record the
-- same payout twice and lose the first reference.
CREATE OR REPLACE FUNCTION public.admin_mark_payouts(p_ids uuid[], p_reference text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  wanted uuid[] := ARRAY(SELECT DISTINCT unnest(p_ids));
  done   int;
BEGIN
  PERFORM private.require_admin();
  IF btrim(coalesce(p_reference, '')) = '' OR length(p_reference) > 200 THEN
    RAISE EXCEPTION 'Enter the payout reference (UTR or UPI transaction ID).';
  END IF;
  UPDATE public.booking_requests
  SET payout_status = 'paid', payout_reference = btrim(p_reference), payout_paid_at = now()
  WHERE id = ANY (wanted) AND status = 'completed' AND payment_status = 'paid' AND payout_status = 'pending' AND NOT needs_review;
  GET DIAGNOSTICS done = ROW_COUNT;
  IF done = 0 OR done <> cardinality(wanted) THEN
    -- Undoes the update above: all of them or none.
    RAISE EXCEPTION 'Only completed, paid sessions with a payout still due can be marked. Refresh the page and check the list.';
  END IF;
  RETURN now();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_payouts(), public.admin_mark_payouts(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payouts(), public.admin_mark_payouts(uuid[], text) TO authenticated;

-- -----------------------------------------------------------------------------
-- An unpaid registration used to hold its seat for ever, so a few accounts could
-- fill a paid workshop for nothing. Now it holds the seat for 30 minutes, and
-- starting the payment checks for a seat again.
-- -----------------------------------------------------------------------------
ALTER TABLE public.session_registrations ADD COLUMN IF NOT EXISTS seat_held_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.start_seat_hold()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.seat_held_at := now(); RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS b_start_seat_hold ON public.session_registrations;
CREATE TRIGGER b_start_seat_hold BEFORE INSERT ON public.session_registrations
FOR EACH ROW EXECUTE FUNCTION public.start_seat_hold();

CREATE OR REPLACE FUNCTION private.workshop_seats_taken(p_session_id uuid, p_except uuid DEFAULT NULL)
RETURNS bigint LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT count(*) FROM public.session_registrations r
  WHERE r.session_id = p_session_id AND r.id IS DISTINCT FROM p_except
    AND (r.payment_status IS DISTINCT FROM 'pending' OR r.seat_held_at > now() - interval '30 minutes')
$$;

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
    taken := private.workshop_seats_taken(p_session_id);
    IF taken >= s.capacity THEN problem := 'This session is full.'; END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.workshop_registration_counts()
RETURNS TABLE (session_id uuid, registered bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT s.id, private.workshop_seats_taken(s.id) FROM public.workshop_sessions s $$;

-- Called by create-razorpay-order. False when the seat went to someone else.
CREATE OR REPLACE FUNCTION public.hold_workshop_seat(p_registration_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE s public.workshop_sessions%ROWTYPE;
BEGIN
  SELECT w.* INTO s FROM public.workshop_sessions w
  JOIN public.session_registrations r ON r.session_id = w.id WHERE r.id = p_registration_id FOR UPDATE OF w;
  IF NOT FOUND OR private.workshop_seats_taken(s.id, p_registration_id) >= s.capacity THEN RETURN false; END IF;
  UPDATE public.session_registrations SET seat_held_at = now() WHERE id = p_registration_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.hold_workshop_seat(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_workshop_seat(uuid) TO service_role;

-- Deleting a workshop could take the record of who paid with it.
CREATE OR REPLACE FUNCTION public.keep_paid_workshops()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND EXISTS (SELECT 1 FROM public.session_registrations r WHERE r.session_id = OLD.id AND r.payment_status = 'paid') THEN
    RAISE EXCEPTION 'People have paid for this session. Set its status to cancelled instead, so their payments stay on record.';
  END IF;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS b_keep_paid_workshops ON public.workshop_sessions;
CREATE TRIGGER b_keep_paid_workshops BEFORE DELETE ON public.workshop_sessions
FOR EACH ROW EXECUTE FUNCTION public.keep_paid_workshops();

COMMIT;
