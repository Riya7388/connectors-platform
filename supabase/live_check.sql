-- Checks the settings of the LIVE database. Changes nothing.
-- Paste into the Supabase SQL editor after running the files in migrations/.
-- Every row with FIX needs attention. LOOK means: read it and decide.
WITH api(role) AS (VALUES ('anon'), ('authenticated')),
tables AS (SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')),
funcs AS (
  SELECT p.oid, p.oid::regprocedure::text AS sig, p.proname, p.proconfig, has_function_privilege('anon', p.oid, 'execute') AS visitors
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
    AND has_function_privilege('authenticated', p.oid, 'execute')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')),
known(proname) AS (VALUES ('app_booking_terms'), ('app_can_vote'), ('app_is_admin'), ('app_is_our_photo'), ('app_is_participant'),
  ('app_my_email'), ('app_owns_mentor'), ('app_poll_is_public'), ('app_registration_terms'), ('app_uploads_today'), ('confirm_session_outcome'),
  ('is_chat_participant'), ('is_mentor_for_request'), ('poll_vote_counts'), ('submit_session_rating'), ('submit_for_approval'), ('withdraw_submission'), ('admin_review_submission'), ('workshop_registration_counts'),
  ('admin_get_workshop_links'), ('admin_list_bookings'), ('admin_list_followups'), ('admin_list_inactive_mentors'), ('admin_list_payouts'), ('admin_lookup_user_id'), ('admin_mark_payouts'),
  ('admin_mark_reminded'), ('admin_remove_bookings'), ('admin_resolve_booking'), ('admin_review_mentor'), ('admin_set_mentor_archived')),
guards(tbl, trg) AS (VALUES ('mentors', 'a_guard_mentors'), ('mentors', 'b_log_mentor_edits'), ('mentors', 'b_guard_mentor_photo'),
  ('booking_requests', 'a_guard_booking_requests'), ('booking_requests', 'b_limit_inserts'), ('booking_requests', 'b_keep_session_answers'),
  ('chat_messages', 'a_guard_chat_messages'), ('session_registrations', 'a_guard_session_registrations'), ('poll_votes', 'b_limit_inserts'),
  ('poll_votes', 'b_keep_vote_in_poll'), ('session_registrations', 'b_start_seat_hold'), ('workshop_sessions', 'b_keep_paid_workshops'),
  ('mentors', 'b_check_mentor_shape'), ('mentors', 'b_set_server_values'), ('booking_requests', 'b_set_server_values'), ('chat_messages', 'a_chat_one_at_a_time'),
  ('booking_requests', 'b_limit_paid_moves'), ('mentor_payout_settings', 'b_check_commission'), ('mentor_payout_settings', 'work_out_waiting_payouts'))
SELECT 'FIX' AS result, 'Table without row security: anyone can read or change it' AS problem, relname::text AS what FROM tables WHERE NOT relrowsecurity
UNION ALL
SELECT 'FIX', 'Guard missing or switched off: run the migrations again', g.tbl || '.' || g.trg FROM guards g
  WHERE NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tbl) AND t.tgname = g.trg AND t.tgenabled <> 'D')
UNION ALL
SELECT 'FIX', 'Everyone may write to this table', p.tablename || ': ' || p.policyname FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.permissive = 'PERMISSIVE' AND p.cmd <> 'SELECT'
    AND p.roles && ARRAY['public', 'anon', 'authenticated']::name[]
    AND coalesce(p.with_check, p.qual) = 'true'
    AND NOT EXISTS (SELECT 1 FROM pg_policies r WHERE r.schemaname = 'public' AND r.tablename = p.tablename AND r.policyname LIKE 'app\_limit\_%')
UNION ALL
SELECT 'LOOK', 'Table we do not know, readable through the API', t.relname::text FROM tables t
  WHERE EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.relname)
    AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.relname AND p.policyname LIKE 'app\_limit\_%')
    AND t.relname NOT IN ('branches', 'colleges', 'exam_branches', 'institutions', 'resource_videos')
UNION ALL
SELECT 'LOOK', 'View that skips row security', c.relname::text FROM pg_class c, api
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm') AND c.relname <> 'mentors_public'
    AND has_table_privilege(api.role, c.oid, 'select') AND NOT coalesce(c.reloptions::text LIKE '%security_invoker=%', false)
UNION ALL
SELECT 'FIX', 'Function with owner rights that is not in this repository, callable by ' || CASE WHEN visitors THEN 'anyone' ELSE 'any user' END, sig
  FROM funcs WHERE proname NOT IN (SELECT proname FROM known)
UNION ALL
SELECT 'FIX', 'Function with owner rights and no fixed search path', sig FROM funcs WHERE NOT coalesce(proconfig::text LIKE '%search_path%', false)
UNION ALL
SELECT 'FIX', 'Private documents are in a public bucket', id::text FROM storage.buckets
  WHERE public AND id IN ('government-ids', 'student-ids', 'achievement-proofs')
UNION ALL
SELECT 'LOOK', 'Public bucket we do not know', id::text FROM storage.buckets
  WHERE public AND id NOT IN ('government-ids', 'student-ids', 'achievement-proofs', 'profile-photos')
UNION ALL
SELECT 'FIX', 'Bucket accepts any type or size of file', id::text FROM storage.buckets WHERE allowed_mime_types IS NULL OR file_size_limit IS NULL
UNION ALL
SELECT 'FIX', 'Storage limits missing: run the migrations again', n.name FROM (VALUES ('app_private_docs_limit'), ('app_upload_limit'), ('app_update_limit'), ('app_delete_limit')) n(name)
  WHERE NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'storage' AND p.tablename = 'objects' AND p.policyname = n.name)
UNION ALL
SELECT 'LOOK', 'Is this person really an admin?', coalesce(u.email::text, a.user_id::text) FROM public.admins a LEFT JOIN auth.users u ON u.id = a.user_id
UNION ALL
SELECT 'LOOK', 'Scheduled job: check that it holds no key', jobname::text FROM cron.job WHERE jobname NOT IN ('session-maintenance-job', 'auto-offline-mentors-job', 'usage-cleanup-job')
UNION ALL
SELECT 'FIX', 'Function with a key written into it: replace that key, then remove it here', p.oid::regprocedure::text FROM pg_proc p
  WHERE p.pronamespace IN ('public'::regnamespace, 'private'::regnamespace) AND p.prosrc ~ 'eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9]|rzp_(live|test)_[A-Za-z0-9]'
UNION ALL
SELECT 'FIX', 'Users can read our fee and payout details: run the migrations again', 'booking_requests'
  WHERE has_column_privilege('authenticated', 'public.booking_requests', 'platform_fee', 'select')
UNION ALL
SELECT 'FIX', 'Mentor without a name: can break pages that list mentors', id::text FROM public.mentors WHERE btrim(coalesce(full_name, '')) = ''
UNION ALL
SELECT 'LOOK', 'Approved mentor who is not shown to students: approve them again in the admin console, or restore them under Clean up',
  id::text || CASE WHEN is_archived THEN ' (hidden)' ELSE ' (not verified)' END
  FROM public.mentors WHERE application_status = 'approved' AND (is_archived OR verified IS NOT TRUE)
UNION ALL
SELECT 'LOOK', 'Paid session with no mentor payout worked out: does the mentor still need to be paid?', id::text FROM public.booking_requests
  WHERE payment_status = 'paid' AND mentor_payout IS NULL
UNION ALL
SELECT 'FIX', 'Mentors may be able to publish without approval: run the migrations again', t.name || ' (' || c.cmd || ')'
  FROM (VALUES ('workshop_sessions'), ('polls'), ('poll_options'), ('speakers')) t(name), (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) c(cmd)
  WHERE NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.name AND p.cmd = c.cmd
    AND p.permissive = 'RESTRICTIVE' AND coalesce(p.with_check, p.qual) LIKE '%app_is_admin()%')
UNION ALL
SELECT 'FIX', 'Proposals can be changed around the approval: run the migrations again', a.role
  FROM api a WHERE has_table_privilege(a.role, 'public.mentor_submissions', 'insert, update, delete')
ORDER BY 1, 2, 3;
