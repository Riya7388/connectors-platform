-- =============================================================================
-- Fifth security audit. Run after 20261228000300. Idempotent, one transaction.
-- =============================================================================
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. "Hide" took a mentor out of the lists, but the profile could still be read
--    by anyone through the API or an old link. Now only the mentor, their own
--    students (whose chats show the name) and admins still see it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.mentors_public WITH (security_barrier = true) AS
SELECT id, user_id, is_paid, full_name, profile_photo_url, college_name, branch,
       graduation_year, exam_category, exam_branch, current_organization,
       years_of_experience, ca_stage, upsc_stage, target_exam, target_college,
       other_exam, bio, pricing, verified, areas_of_expertise, languages_known,
       free_intro_session, rating, city, is_online, last_online_at,
       availability_time, achievements, goals, mentor_tag, mentor_tag_other,
       expertise_other, session_durations, top_achievement, journey_tags,
       help_statement, milestones, is_archived
FROM public.mentors m
WHERE application_status = 'approved' AND verified = true
  AND (NOT is_archived OR user_id = auth.uid() OR public.app_is_admin()
       OR EXISTS (SELECT 1 FROM public.booking_requests b WHERE b.mentor_id = m.id AND b.student_id = auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. A mentor could push a paid session up to a year away, again and again. Until
--    the new time the student cannot report that it never took place.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limit_paid_moves()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.app_is_admin()
     AND OLD.status = 'time_confirmed' AND OLD.payment_status = 'paid'
     AND (NEW.confirmed_date IS DISTINCT FROM OLD.confirmed_date OR NEW.confirmed_time IS DISTINCT FROM OLD.confirmed_time)
     AND public.app_ist_timestamp(NEW.confirmed_date::text, NEW.confirmed_time::text)
         > greatest(now(), public.app_ist_timestamp(OLD.confirmed_date::text, OLD.confirmed_time::text)) + interval '30 days' THEN
    RAISE EXCEPTION 'A paid session can be moved by 30 days at most. Please contact support if you need longer.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS b_limit_paid_moves ON public.booking_requests;
CREATE TRIGGER b_limit_paid_moves BEFORE UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.limit_paid_moves();

-- -----------------------------------------------------------------------------
-- 3. A payment made before the mentor's commission was set never reached the
--    payouts page, so the mentor was silently not paid. It is now listed there,
--    and worked out as soon as the commission is set.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_commission()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.commission_percent IS NOT NULL AND NEW.commission_percent::numeric NOT BETWEEN 0 AND 100 THEN
    RAISE EXCEPTION 'The commission must be between 0 and 100 percent.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.work_out_waiting_payouts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.commission_percent IS NOT NULL THEN
    UPDATE public.booking_requests
    SET platform_fee  = round(amount_due::numeric * NEW.commission_percent::numeric / 100, 2),
        mentor_payout = amount_due::numeric - round(amount_due::numeric * NEW.commission_percent::numeric / 100, 2)
    WHERE mentor_id = NEW.mentor_id AND payment_status = 'paid' AND payout_status = 'pending' AND mentor_payout IS NULL;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.work_out_waiting_payouts() FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF to_regclass('public.mentor_payout_settings') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS b_check_commission ON public.mentor_payout_settings;
    CREATE TRIGGER b_check_commission BEFORE INSERT OR UPDATE ON public.mentor_payout_settings
    FOR EACH ROW EXECUTE FUNCTION public.check_commission();
    DROP TRIGGER IF EXISTS work_out_waiting_payouts ON public.mentor_payout_settings;
    CREATE TRIGGER work_out_waiting_payouts AFTER INSERT OR UPDATE ON public.mentor_payout_settings
    FOR EACH ROW EXECUTE FUNCTION public.work_out_waiting_payouts();
  END IF;
END $$;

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
  IF EXISTS (SELECT 1 FROM public.booking_requests WHERE id = ANY (wanted) AND payout_status = 'pending' AND mentor_payout IS NULL) THEN
    RAISE EXCEPTION 'Set this mentor''s commission first, so that the payout can be worked out.';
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
REVOKE ALL ON FUNCTION public.admin_mark_payouts(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_payouts(uuid[], text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Who used the assistant on which day was kept for ever. Only today counts.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_cleanup()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ DELETE FROM private.ai_usage WHERE day < current_date - 30 $$;
REVOKE ALL ON FUNCTION private.run_cleanup() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'usage-cleanup-job';
SELECT cron.schedule('usage-cleanup-job', '17 21 * * *', $$ SELECT private.run_cleanup(); $$);

NOTIFY pgrst, 'reload schema';
COMMIT;
