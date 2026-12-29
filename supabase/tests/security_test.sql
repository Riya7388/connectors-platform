\set QUIET on
-- Helpers -------------------------------------------------------------------
CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO anon, authenticated;
CREATE TABLE t.results (name text, ok boolean, detail text);
-- Runs SQL as an API user. Returns 'error: ...' or the number of rows touched.
CREATE FUNCTION t.act(who text, sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce((SELECT id::text FROM auth.users WHERE email LIKE who || '@%'), ''), true);
  EXECUTE format('SET LOCAL ROLE %I', CASE WHEN who = 'anon' THEN 'anon' ELSE 'authenticated' END);
  BEGIN
    EXECUTE sql; GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; RETURN 'error: ' || SQLERRM;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN n::text;
END $$;
CREATE FUNCTION t.blocked(name text, who text, sql text, expect text DEFAULT '') RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text := t.act(who, sql);
BEGIN INSERT INTO t.results VALUES (name, (r LIKE 'error: %' AND r ILIKE '%'||expect||'%') OR (r = '0' AND expect = ''), r); END $$;
CREATE FUNCTION t.allowed(name text, who text, sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text := t.act(who, sql);
BEGIN INSERT INTO t.results VALUES (name, r NOT LIKE 'error: %' AND r <> '0', r); END $$;
CREATE FUNCTION t.is(name text, got anyelement, want anyelement) RETURNS void LANGUAGE sql
AS $$ INSERT INTO t.results VALUES (name, got IS NOT DISTINCT FROM want, format('got %s, want %s', got, want)) $$;

-- Data ----------------------------------------------------------------------
INSERT INTO auth.users (id, email) SELECT ('00000000-0000-0000-0000-00000000000'||n)::uuid, e FROM (VALUES
 (1,'admin@x.in'),(2,'mentor@x.in'),(3,'student@x.in'),(4,'other@x.in'),(5,'paidmentor@x.in'),(6,'nit@cse.nitrr.ac.in'),(7,'fakenit@evilnitrr.ac.in'),(8,'applicant@x.in')) v(n,e);
INSERT INTO public.admins VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO public.mentors (id,user_id,full_name,application_status,verified,is_paid,pricing,college_name,phone_number,session_durations) VALUES
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Free M','approved',true,false,'{"30 min":"500"}','NIT','999','["30 min"]'),
 ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005','Paid M','approved',true,true,'{"30 min":"500"}','IIT','888','["30 min"]');
\set free  '\'10000000-0000-0000-0000-000000000002\''
\set paid  '\'10000000-0000-0000-0000-000000000005\''
\set stu   '\'00000000-0000-0000-0000-000000000003\''

-- Mentor applications ---------------------------------------------------------
SELECT t.allowed('apply as mentor','applicant',$$INSERT INTO mentors (user_id,full_name,application_status,verified,is_paid,rating) VALUES (auth.uid(),'A','approved',true,true,5)$$);
SELECT t.is('self-approval ignored on insert',(SELECT application_status||verified||is_paid||coalesce(rating::text,'-') FROM mentors WHERE full_name='A'),'pendingfalsefalse-'::text);
SELECT t.allowed('edit own application','applicant',$$UPDATE mentors SET bio='hi', application_status='approved', verified=true, is_paid=true WHERE full_name='A'$$);
SELECT t.is('self-approval ignored on update',(SELECT application_status||verified||is_paid||bio FROM mentors WHERE full_name='A'),'pendingfalsefalsehi'::text);
SELECT t.blocked('edit another mentor','applicant',$$UPDATE mentors SET bio='x' WHERE full_name='Free M'$$);
SELECT t.blocked('read other mentors private data','student','SELECT phone_number FROM mentors');
SELECT t.blocked('anon reads mentors table','anon','SELECT phone_number FROM mentors');
SELECT t.allowed('anon reads public directory','anon','SELECT * FROM mentors_public');
SELECT t.is('pending applicant not listed',(SELECT count(*) FROM mentors_public WHERE full_name='A'),0::bigint);
SELECT t.allowed('approved mentor edits','mentor',$$UPDATE mentors SET college_name='Fake', bio='ok' WHERE full_name='Free M'$$);
SELECT t.is('college locked after approval',(SELECT college_name||bio FROM mentors WHERE full_name='Free M'),'NITok'::text);
SELECT t.blocked('non-admin approves','applicant',$$SELECT admin_review_mentor((SELECT id FROM mentors WHERE full_name='A'),true)$$,'authorised');
SELECT t.blocked('reject without reason','admin',$$SELECT admin_review_mentor((SELECT id FROM mentors WHERE full_name='A'),false)$$,'why');
SELECT t.allowed('admin rejects','admin',$$SELECT admin_review_mentor((SELECT id FROM mentors WHERE full_name='A'),false,'Blurry ID')$$);
SELECT t.allowed('reapply','applicant',$$UPDATE mentors SET application_status='pending' WHERE full_name='A'$$);
SELECT t.is('reapplied',(SELECT application_status FROM mentors WHERE full_name='A'),'pending'::text);
SELECT t.allowed('admin approves','admin',$$SELECT admin_review_mentor((SELECT id FROM mentors WHERE full_name='A'),true)$$);
SELECT t.is('listed once approved',(SELECT count(*) FROM mentors_public WHERE full_name='A'),1::bigint);
SELECT t.is('approval + rejection emails',(SELECT string_agg(body->>'type',',' ORDER BY id) FROM net.sent),'mentor_rejected,mentor_approved'::text);
SELECT t.is('email carries secret, not anon key',(SELECT bool_and(verify_internal_secret(headers->>'x-internal-secret') AND NOT headers ? 'Authorization') FROM net.sent),true);
SELECT t.blocked('secret check not public','student',$$SELECT verify_internal_secret('x')$$,'permission');
SELECT t.blocked('private settings not public','student','SELECT * FROM private.app_settings','permission');
SELECT t.blocked('make self admin','student','INSERT INTO admins VALUES (auth.uid())','policy');
SELECT t.blocked('old admin rpc closed','student','SELECT get_admin_booking_requests()','permission');
SELECT t.blocked('list bookings as student','student','SELECT * FROM admin_list_bookings()','authorised');
SELECT t.blocked('look up users by email','student',$$SELECT admin_lookup_user_id('admin@x.in')$$,'authorised');

-- Booking ---------------------------------------------------------------------
SELECT t.allowed('request with forged fields','student',$$INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,meet_link,requested_duration_minutes)
  VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'10000000-0000-0000-0000-000000000005','completed','paid','https://a.b',30)$$);
SELECT t.is('forged fields reset',(SELECT status||payment_status||coalesce(meet_link,'-') FROM booking_requests),'pendingnot_required-'::text);
SELECT t.blocked('book for someone else','student',$$INSERT INTO booking_requests (student_id,mentor_id) VALUES ('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000009')$$,'not accepting');
SELECT t.blocked('book self','mentor',$$INSERT INTO booking_requests (student_id,mentor_id) VALUES (auth.uid(),'10000000-0000-0000-0000-000000000002')$$,'yourself');
SELECT t.blocked('paid mentor, unpriced length','student',$$INSERT INTO booking_requests (student_id,mentor_id,requested_duration_minutes) VALUES (auth.uid(),'10000000-0000-0000-0000-000000000005',15)$$,'length');
SELECT t.blocked('stranger reads booking','other','SELECT * FROM booking_requests');
SELECT t.blocked('student marks own booking paid','student',$$UPDATE booking_requests SET payment_status='paid'$$);
SELECT t.blocked('mentor skips to completed','paidmentor',$$UPDATE booking_requests SET status='completed'$$,'cannot go');
SELECT t.blocked('message before acceptance','student',$$INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'hi')$$,'closed');
SELECT t.allowed('mentor accepts','paidmentor',$$UPDATE booking_requests SET status='accepted'$$);
SELECT t.blocked('schedule in the past','paidmentor',$$UPDATE booking_requests SET status='time_confirmed',confirmed_date=current_date-1,confirmed_time='10:00'$$,'already passed');
-- 5:29 hours ahead of UTC now is one minute ago in India
SELECT t.blocked('past in IST though future in UTC','paidmentor',$$UPDATE booking_requests SET status='time_confirmed',confirmed_date=((now() at time zone 'utc')+interval '5h29m')::date,confirmed_time=((now() at time zone 'utc')+interval '5h29m')::time$$,'already passed');
SELECT t.allowed('mentor confirms with a fake price','paidmentor',$$UPDATE booking_requests SET status='time_confirmed',confirmed_date=current_date+3,confirmed_time='10:00',payment_status='not_required',amount_due=1,mentor_payout=99999$$);
SELECT t.is('price from server',(SELECT payment_status||amount_due||coalesce(mentor_payout::text,'-') FROM booking_requests),'pending500-'::text);
SELECT t.is('payment due within a day',(SELECT payment_due_at <= now()+interval '24h' FROM booking_requests),true);
SELECT t.blocked('meet link before payment','paidmentor',$$UPDATE booking_requests SET meet_link='https://meet.google.com/x'$$,'once the student has paid');
SELECT t.blocked('answer before payment','student',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000001',true)$$,'not confirmed');
UPDATE booking_requests SET payment_status='paid', razorpay_payment_id='p';
SELECT t.is('payment email',(SELECT count(*) FROM net.sent WHERE body->>'type'='payment_success'),1::bigint);
SELECT t.blocked('javascript: meet link','paidmentor',$$UPDATE booking_requests SET meet_link='javascript:alert(1)'$$,'valid https');
SELECT t.allowed('meet link after payment','paidmentor',$$UPDATE booking_requests SET meet_link='https://meet.google.com/x'$$);
SELECT t.allowed('reschedule keeps payment','paidmentor',$$UPDATE booking_requests SET confirmed_date=current_date+4,payment_status='pending'$$);
SELECT t.is('still paid',(SELECT payment_status FROM booking_requests),'paid'::text);
SELECT t.is('notices written',(SELECT count(*) FROM chat_messages WHERE is_system),2::bigint);

-- Chat --------------------------------------------------------------------------
SELECT t.blocked('forged system message','student',$$INSERT INTO chat_messages (booking_request_id,sender_id,message,is_system) VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'Pay here',true)$$,'System');
SELECT t.blocked('stranger writes','other',$$INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'x')$$);
DO $$ BEGIN FOR i IN 1..10 LOOP PERFORM t.act('student',$q$INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'m')$q$); PERFORM pg_sleep(0.001); END LOOP; END $$;
UPDATE chat_messages SET created_at = created_at + interval '1 second' WHERE NOT is_system; -- test runs share now()
SELECT t.is('10 messages sent',(SELECT count(*) FROM chat_messages WHERE NOT is_system),10::bigint);
SELECT t.blocked('11th message','student',$$INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('20000000-0000-0000-0000-000000000001',auth.uid(),'m')$$,'limit');
SELECT t.allowed('recipient marks read','paidmentor',$$UPDATE chat_messages SET read_at=now(), message='edited' WHERE NOT is_system$$);
SELECT t.is('but cannot edit',(SELECT count(*) FROM chat_messages WHERE message='edited' OR (NOT is_system AND read_at IS NULL)),0::bigint);

-- Outcomes and ratings --------------------------------------------------------
\set b1 '\'20000000-0000-0000-0000-000000000001\''
SELECT t.blocked('answer before start','student',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000001',true)$$,'once the session');
SELECT t.blocked('rate before start','student',$$SELECT submit_session_rating('20000000-0000-0000-0000-000000000001',5)$$,'once the session');
UPDATE booking_requests SET confirmed_date=current_date-1;
DELETE FROM net.sent; SELECT private.run_session_maintenance(); SELECT private.run_session_maintenance();
SELECT t.is('past session is NOT auto-completed',(SELECT status FROM booking_requests),'time_confirmed'::text);
SELECT t.is('feedback asked once',(SELECT string_agg(body->>'type',',') FROM net.sent),'session_feedback'::text);
SELECT t.allowed('paid: mentor says it happened','paidmentor',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000001',true)$$);
SELECT t.is('paid: not enough on its own',(SELECT status||needs_review FROM booking_requests),'time_confirmedfalse'::text);
SELECT t.blocked('stranger answers','other',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000001',true)$$,'not found');
SELECT t.allowed('paid: student disagrees','student',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000001',false)$$);
SELECT t.is('dispute goes to admin',(SELECT status||needs_review FROM booking_requests),'time_confirmedtrue'::text);
SELECT t.blocked('direct rating insert','student',$$INSERT INTO session_ratings (booking_request_id,mentor_id,rated_by,rating) VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',auth.uid(),1)$$,'policy');
SELECT t.blocked('mentor rates self','paidmentor',$$SELECT submit_session_rating('20000000-0000-0000-0000-000000000001',5)$$,'not found');
SELECT t.allowed('student rates','student',$$SELECT submit_session_rating('20000000-0000-0000-0000-000000000001',4,'Good')$$);
SELECT t.is('rating completes session',(SELECT status||needs_review FROM booking_requests),'completedfalse'::text);
SELECT t.is('mentor average updated',(SELECT rating FROM mentors WHERE id=:paid),4.00);
SELECT t.blocked('move rating to other mentor','student',$$UPDATE session_ratings SET mentor_id='10000000-0000-0000-0000-000000000002'$$,'permission');
SELECT t.blocked('remove a paid booking? kept','anon',$$DELETE FROM booking_requests$$);
SELECT t.allowed('admin remove call','admin',$$SELECT admin_remove_bookings(ARRAY['20000000-0000-0000-0000-000000000001'::uuid])$$);
SELECT t.is('paid booking survives',(SELECT count(*) FROM booking_requests),1::bigint);

-- Free booking, reminders, expiry ----------------------------------------------
SELECT t.allowed('free request','student',$$INSERT INTO booking_requests (id,student_id,mentor_id) VALUES ('20000000-0000-0000-0000-000000000002',auth.uid(),'10000000-0000-0000-0000-000000000002')$$);
SELECT t.act('mentor',$$UPDATE booking_requests SET status='accepted'$$);
SELECT t.allowed('confirm for tomorrow','mentor',$$UPDATE booking_requests SET status='time_confirmed',confirmed_date=((now()+interval '20h') at time zone 'Asia/Kolkata')::date,confirmed_time=((now()+interval '20h') at time zone 'Asia/Kolkata')::time$$);
SELECT t.is('free mode needs no payment',(SELECT payment_status FROM booking_requests WHERE mentor_id=:free),'not_required'::text);
DELETE FROM net.sent; SELECT private.run_session_maintenance(); SELECT private.run_session_maintenance();
SELECT t.is('one day-before reminder',(SELECT string_agg(body->>'type',',') FROM net.sent),'session_reminder_day'::text);
UPDATE booking_requests SET confirmed_date=((now()+interval '30min') at time zone 'Asia/Kolkata')::date,confirmed_time=((now()+interval '30min') at time zone 'Asia/Kolkata')::time WHERE mentor_id=:free;
DELETE FROM net.sent; SELECT private.run_session_maintenance(); SELECT private.run_session_maintenance();
SELECT t.is('one 30-minute reminder',(SELECT string_agg(body->>'type',',') FROM net.sent),'session_reminder'::text);
UPDATE booking_requests SET confirmed_date=current_date-1 WHERE mentor_id=:free;
SELECT t.allowed('free: mentor says it did not happen','mentor',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-000000000002',false)$$);
SELECT t.is('free: not held',(SELECT status FROM booking_requests WHERE mentor_id=:free),'not_held'::text);
SELECT t.allowed('removes unfinished booking','admin',$$SELECT admin_remove_bookings(ARRAY['20000000-0000-0000-0000-000000000002'::uuid])$$);
SELECT t.is('removed',(SELECT count(*) FROM booking_requests WHERE mentor_id=:free),0::bigint);
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,payment_due_at,confirmed_date,confirmed_time) VALUES ('20000000-0000-0000-0000-000000000003',:stu,:paid,'time_confirmed','pending',now()-interval '1h',current_date+1,'10:00');
SELECT private.run_session_maintenance();
SELECT t.is('unpaid slot released',(SELECT status FROM booking_requests WHERE id='20000000-0000-0000-0000-000000000003'),'expired'::text);
SELECT t.is('old jobs gone',(SELECT string_agg(jobname,',' ORDER BY jobname) FROM cron.job),'auto-offline-mentors-job,session-maintenance-job,usage-cleanup-job'::text);
SELECT t.allowed('list inactive mentors','admin','SELECT * FROM admin_list_inactive_mentors(0)');
SELECT t.allowed('list bookings','admin','SELECT * FROM admin_list_bookings()');
SELECT t.act('admin',$$SELECT admin_set_mentor_archived('10000000-0000-0000-0000-000000000002',true)$$);
SELECT t.blocked('book archived mentor','student',$$INSERT INTO booking_requests (student_id,mentor_id) VALUES (auth.uid(),'10000000-0000-0000-0000-000000000002')$$,'not accepting');

-- Workshops ----------------------------------------------------------------------
INSERT INTO workshop_sessions (id,title,session_date,start_time,duration_minutes,access_type,price_amount,meet_link,capacity,status) VALUES
 ('30000000-0000-0000-0000-000000000001','Paid W',current_date+2,'18:00',60,'nit_free_others_paid',49900,'https://secret',3,'upcoming');
SELECT t.blocked('workshop link readable','student','SELECT meet_link FROM workshop_sessions','permission');
SELECT t.allowed('workshop details readable','anon','SELECT title FROM workshop_sessions');
SELECT t.allowed('admin gets links','admin','SELECT * FROM admin_get_workshop_links()');
SELECT t.blocked('student gets links','student','SELECT * FROM admin_get_workshop_links()','authorised');
\set reg 'INSERT INTO session_registrations (session_id,user_id,full_name,email,is_nit_verified,payment_status) VALUES (\'30000000-0000-0000-0000-000000000001\',auth.uid(),\'N\',\'a@nitrr.ac.in\',true,\'paid\')'
SELECT t.allowed('register claiming paid + NIT','student',:'reg');
SELECT t.act('nit',:'reg'); SELECT t.act('fakenit',:'reg');
SELECT t.is('claims overwritten',(SELECT string_agg(payment_status||is_nit_verified,',' ORDER BY user_id) FROM session_registrations),'pendingfalse,not_requiredtrue,pendingfalse'::text);
SELECT t.is('email from account',(SELECT email FROM session_registrations WHERE user_id=:stu),'student@x.in'::text);
SELECT t.blocked('full workshop','other',:'reg','full');
SELECT t.act('student',$$UPDATE session_registrations SET payment_status='paid'$$);
SELECT t.is('cannot mark self paid',(SELECT payment_status FROM session_registrations WHERE user_id=:stu),'pending'::text);
SELECT t.blocked('see who registered','other','SELECT email, phone FROM session_registrations');
SELECT t.blocked('workshop in the past','admin',$$INSERT INTO workshop_sessions (title,session_date,start_time,status) VALUES ('x',current_date-1,'10:00','upcoming')$$,'already passed');
SELECT t.blocked('student edits workshop','student',$$UPDATE workshop_sessions SET price_amount=0$$);

-- The rest --------------------------------------------------------------------------
INSERT INTO storage.objects (bucket_id,name,owner_id) VALUES ('government-ids','x','00000000-0000-0000-0000-000000000002');
SELECT t.blocked('read someone''s ID scan','student','SELECT * FROM storage.objects');
SELECT t.allowed('admin reads ID scan','admin','SELECT * FROM storage.objects');
SELECT t.is('ID buckets private',(SELECT bool_or(public) FROM storage.buckets WHERE id<>'profile-photos'),false);
SELECT t.blocked('anon upload','anon',$$INSERT INTO storage.objects (bucket_id,name) VALUES ('profile-photos','x')$$,'policy');
INSERT INTO mentor_payout_settings VALUES (:paid,20,'upi@x'); INSERT INTO student_profiles VALUES (:stu,'9876543210');
SELECT t.blocked('read payout details','student','SELECT * FROM mentor_payout_settings');
SELECT t.blocked('read student phones','mentor','SELECT * FROM student_profiles');
SELECT t.blocked('reset AI limit','student','DELETE FROM chat_usage','permission');
INSERT INTO polls (id,question,status,nit_only) VALUES ('40000000-0000-0000-0000-000000000001','q','active',true);
INSERT INTO poll_options (id,poll_id,label) VALUES ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','a');
\set vote 'INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES (\'40000000-0000-0000-0000-000000000001\',\'50000000-0000-0000-0000-000000000001\',auth.uid())'
SELECT t.blocked('outsider votes in NIT poll','fakenit',:'vote','policy');
SELECT t.allowed('NIT student votes','nit',:'vote');
SELECT t.blocked('student adds video','student',$$INSERT INTO resource_videos (title,url) VALUES ('x','https://youtu.be/x')$$,'policy');
SELECT t.blocked('javascript: video','admin',$$INSERT INTO resource_videos (title,url) VALUES ('x','javascript:alert(1)')$$,'check');
SELECT t.allowed('admin adds video','admin',$$INSERT INTO resource_videos (title,url) VALUES ('x','https://youtu.be/x')$$);
SELECT t.is('AI quota counts',(consume_ai_quota(:stu,'f',2), consume_ai_quota(:stu,'f',2), consume_ai_quota(:stu,'f',2))::text,'(t,t,f)'::text);

-- Second audit -----------------------------------------------------------------------
SELECT t.blocked('see who voted for what','other','SELECT user_id FROM poll_votes');
SELECT t.blocked('anon sees voters','anon','SELECT user_id FROM poll_votes');
SELECT t.allowed('voter sees own vote','nit','SELECT user_id FROM poll_votes');
SELECT t.blocked('voting twice','nit',:'vote','already');
SELECT t.is('poll totals without names',(SELECT string_agg(votes::text,',') FROM poll_vote_counts()),'1'::text);
SELECT t.blocked('anon sees who rated whom','anon','SELECT rated_by FROM session_ratings');
SELECT t.allowed('student sees own rating','student','SELECT rating FROM session_ratings');
-- One student flooding a mentor's inbox
SELECT t.act('admin',$$SELECT admin_set_mentor_archived('10000000-0000-0000-0000-000000000002',false)$$);
\set ask 'INSERT INTO booking_requests (student_id,mentor_id) VALUES (auth.uid(),\'10000000-0000-0000-0000-000000000002\')'
SELECT t.allowed('first request','other',:'ask');
SELECT t.blocked('second open request to one mentor','other',:'ask','already have');
DO $$ BEGIN FOR i IN 1..10 LOOP
  INSERT INTO booking_requests (student_id,mentor_id,status) VALUES ('00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000002','declined');
END LOOP; END $$;
SELECT t.blocked('eleventh request in a day','nit',:'ask','today');
-- A mentor wiping a student's complaint by moving the session
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,student_outcome,needs_review,confirmed_date,confirmed_time)
 VALUES ('20000000-0000-0000-0000-000000000009',:stu,:paid,'time_confirmed','paid','not_held',true,current_date-1,'10:00');
SELECT t.blocked('mentor reschedules away a dispute','paidmentor',$$UPDATE booking_requests SET confirmed_date=current_date+5 WHERE id='20000000-0000-0000-0000-000000000009'$$,'already');
SELECT t.is('dispute still there',(SELECT needs_review FROM booking_requests WHERE id='20000000-0000-0000-0000-000000000009'),true);
-- Flooding the admins
\set report 'INSERT INTO session_reports (booking_request_id,reported_by,reason,status) VALUES (\'20000000-0000-0000-0000-000000000009\',auth.uid(),\'x\',\'open\')'
SELECT t.allowed('report 1','student',:'report'); SELECT t.allowed('report 2','student',:'report'); SELECT t.allowed('report 3','student',:'report');
SELECT t.blocked('report 4','student',:'report','already');
\set idea 'INSERT INTO topic_suggestions (user_id,title,email,status) VALUES (auth.uid(),\'t\',\'victim@x.in\',\'new\')'
SELECT t.allowed('suggestion 1','student',:'idea'); SELECT t.allowed('suggestion 2','student',:'idea'); SELECT t.allowed('suggestion 3','student',:'idea');
SELECT t.blocked('suggestion 4','student',:'idea','already');
SELECT t.is('suggestion email is the real one',(SELECT count(*) FROM topic_suggestions WHERE email='victim@x.in'),0::bigint);
-- An approved mentor changing their name and hiding it from the admin's edit log
SELECT t.act('mentor',$$UPDATE mentors SET full_name='Dr Someone Famous', profile_updated_at=NULL, last_edited_fields='{}' WHERE user_id=auth.uid()$$);
SELECT t.is('edit is logged anyway',(SELECT profile_updated_at IS NOT NULL AND 'Full Name'=ANY(last_edited_fields) FROM mentors WHERE id=:free),true);
SELECT t.blocked('second application on one account','applicant',$$INSERT INTO mentors (user_id,full_name) VALUES (auth.uid(),'Again')$$,'already');
SELECT t.is('functions with owner rights fix their search path',(SELECT count(*) FROM pg_proc p WHERE pronamespace='public'::regnamespace AND prosecdef AND NOT coalesce(array_to_string(proconfig,',') LIKE '%search_path%',false)),0::bigint);

-- Third audit ------------------------------------------------------------------------
SELECT t.blocked('ask whether someone else booked a mentor','other',$$SELECT * FROM app_booking_terms('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000003',gen_random_uuid(),30)$$,'authorised');
INSERT INTO polls (id,question,status) VALUES ('40000000-0000-0000-0000-000000000002','secret','draft');
INSERT INTO poll_options (poll_id,label) VALUES ('40000000-0000-0000-0000-000000000002','unannounced guest');
SELECT t.blocked('options of a draft poll','anon',$$SELECT label FROM poll_options WHERE label LIKE 'unann%'$$);
SELECT t.allowed('options of a live poll','anon',$$SELECT label FROM poll_options WHERE label='a'$$);
SELECT t.blocked('1 MB profile text','mentor',$$UPDATE mentors SET bio=repeat('x',1000000) WHERE user_id=auth.uid()$$,'too long');
SELECT t.blocked('1 MB phone number','other',$$INSERT INTO student_profiles VALUES (auth.uid(),repeat('9',1000000))$$,'too long');
SELECT t.blocked('photo on a stranger''s server','mentor',$$UPDATE mentors SET profile_photo_url='https://evil.example/track.png' WHERE user_id=auth.uid()$$,'upload');
SELECT t.blocked('photo from a lookalike path','mentor',$$UPDATE mentors SET profile_photo_url='https://evil.example/storage/v1/object/public/profile-photos/a.png' WHERE user_id=auth.uid()$$,'upload');
SELECT t.allowed('uploaded photo','mentor',$$UPDATE mentors SET profile_photo_url='https://bzktgyzwirsxmtipnckr.supabase.co/storage/v1/object/public/profile-photos/uploads/a.png' WHERE user_id=auth.uid()$$);
UPDATE mentors SET profile_photo_url='https://old.example/me.png' WHERE id=:paid;
SELECT t.allowed('mentor with an older photo can still edit','paidmentor',$$UPDATE mentors SET bio='x' WHERE user_id=auth.uid()$$);
-- Files an admin has checked
SELECT t.blocked('delete own ID scan after review','mentor',$$DELETE FROM storage.objects WHERE bucket_id='government-ids'$$);
SELECT t.blocked('swap own ID scan after review','mentor',$$UPDATE storage.objects SET name='y' WHERE bucket_id='government-ids'$$);
SELECT t.allowed('upload','other',$$INSERT INTO storage.objects (bucket_id,name,owner_id) VALUES ('profile-photos','p',auth.uid()::text)$$);
INSERT INTO storage.objects (bucket_id,name,owner_id) SELECT 'profile-photos','p'||i,'00000000-0000-0000-0000-000000000004' FROM generate_series(1,60) i;
SELECT t.blocked('fill the storage','other',$$INSERT INTO storage.objects (bucket_id,name,owner_id) VALUES ('profile-photos','q',auth.uid()::text)$$,'policy');
-- A mentor moving a session again and again, one email each time
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,confirmed_date,confirmed_time)
 VALUES ('20000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000008',:paid,'time_confirmed','paid',current_date+2,'10:00');
DO $$ BEGIN FOR i IN 3..12 LOOP PERFORM t.act('paidmentor','UPDATE booking_requests SET confirmed_date=current_date+'||i||' WHERE id=''20000000-0000-0000-0000-00000000000a'''); END LOOP; END $$;
SELECT t.is('stops after 5 moves',(SELECT confirmed_date-current_date FROM booking_requests WHERE id='20000000-0000-0000-0000-00000000000a'),7);
-- Every table and admin function, as somebody with no business there
DO $$
DECLARE r record; who text; args text;
BEGIN
  FOR r IN SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' LOOP
    PERFORM t.is(r.relname||' has row security', r.relrowsecurity, true);
    PERFORM t.blocked('visitor empties '||r.relname,'anon','DELETE FROM public.'||quote_ident(r.relname));
    IF r.relname NOT IN ('poll_votes','session_registrations') THEN -- own rows may go
      PERFORM t.blocked('student empties '||r.relname,'nit','DELETE FROM public.'||quote_ident(r.relname));
    END IF;
  END LOOP;
  FOR r IN SELECT oid, proname, proargtypes::oid[] AS types FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'admin\_%' LOOP
    SELECT coalesce(string_agg('NULL::'||format_type(x,NULL),','),'') INTO args FROM unnest(r.types) x;
    PERFORM t.blocked(r.proname||' as student','student',format('SELECT * FROM public.%I(%s)',r.proname,args),'authorised');
    PERFORM t.blocked(r.proname||' as visitor','anon',format('SELECT * FROM public.%I(%s)',r.proname,args),'permission');
  END LOOP;
END $$;

-- Fourth audit: getting round the new limits ---------------------------------------------
INSERT INTO polls (id,question,status) VALUES ('40000000-0000-0000-0000-00000000000a','A','active'),('40000000-0000-0000-0000-00000000000b','B','active');
INSERT INTO poll_options (id,poll_id,label) VALUES ('50000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-00000000000a','a'),('50000000-0000-0000-0000-00000000000b','40000000-0000-0000-0000-00000000000b','b'),('50000000-0000-0000-0000-00000000000c','40000000-0000-0000-0000-00000000000b','c');
SELECT t.act('student',$$INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES ('40000000-0000-0000-0000-00000000000a','50000000-0000-0000-0000-00000000000a',auth.uid())$$);
SELECT t.act('student',$$INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES ('40000000-0000-0000-0000-00000000000b','50000000-0000-0000-0000-00000000000b',auth.uid())$$);
SELECT t.blocked('second vote by moving one from another poll','student',$$UPDATE poll_votes SET poll_id='40000000-0000-0000-0000-00000000000b', option_id='50000000-0000-0000-0000-00000000000b' WHERE poll_id='40000000-0000-0000-0000-00000000000a'$$,'another poll');
SELECT t.allowed('changing a vote still works','student',$$UPDATE poll_votes SET option_id='50000000-0000-0000-0000-00000000000c' WHERE poll_id='40000000-0000-0000-0000-00000000000b'$$);
SELECT t.blocked('option of another poll','student',$$UPDATE poll_votes SET option_id='50000000-0000-0000-0000-00000000000a' WHERE poll_id='40000000-0000-0000-0000-00000000000b'$$,'policy');
SELECT t.blocked('give my vote to somebody else','student',$$UPDATE poll_votes SET user_id='00000000-0000-0000-0000-000000000004'$$,'policy');
SELECT t.act('paidmentor',$$UPDATE booking_requests SET student_id=auth.uid(), mentor_id='10000000-0000-0000-0000-000000000002', amount_due=1, payment_due_at=now()+interval '9 years', razorpay_order_id='x', payout_status='paid', platform_fee=0, mentor_payout=9999 WHERE id='20000000-0000-0000-0000-00000000000a'$$);
SELECT t.is('mentor cannot rewrite the money or the people',(SELECT student_id::text||mentor_id||coalesce(amount_due::text,'-')||coalesce(payment_due_at::text,'-')||coalesce(razorpay_order_id,'-')||coalesce(payout_status,'-')||coalesce(mentor_payout::text,'-') FROM booking_requests WHERE id='20000000-0000-0000-0000-00000000000a'),
  '00000000-0000-0000-0000-00000000000810000000-0000-0000-0000-000000000005-----'::text);
SELECT t.act('mentor',$$UPDATE mentors SET user_id='00000000-0000-0000-0000-000000000003', is_archived=true, verified=false, reviewed_by=auth.uid() WHERE user_id=auth.uid()$$);
SELECT t.is('mentor keeps their own row and flags',(SELECT user_id::text||is_archived||verified||(reviewed_by IS NULL) FROM mentors WHERE id=:free),'00000000-0000-0000-0000-000000000002falsetruetrue'::text);

-- Fifth audit: which columns can each side actually change? ------------------------------------
-- Tries every column of a row, one by one, and lists those that end up different.
CREATE FUNCTION t.writable(who text, tbl text, row_id uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c record; v text; before jsonb; after jsonb; hit text[] := '{}';
BEGIN
  FOR c IN SELECT column_name AS n, udt_name AS u FROM information_schema.columns WHERE table_schema='public' AND table_name=tbl ORDER BY 1 LOOP
    v := CASE WHEN c.u IN ('text','varchar') THEN '''https://tampered.example/x''' WHEN c.u='bool' THEN 'NOT coalesce('||quote_ident(c.n)||',false)'
      WHEN c.u IN ('int4','int8','numeric','float8') THEN '5' WHEN c.u='uuid' THEN '''00000000-0000-0000-0000-000000000004'''
      WHEN c.u='date' THEN 'current_date+9' WHEN c.u='time' THEN '''03:03''' WHEN c.u='timestamptz' THEN 'now()+interval ''9 years'''
      WHEN c.u='jsonb' THEN '''{"30 min":"4"}''' WHEN c.u='_text' THEN 'ARRAY[''tampered'']' ELSE 'NULL' END;
    EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tbl) INTO before USING row_id;
    BEGIN
      PERFORM t.act(who, format('UPDATE public.%I SET %I=%s WHERE id=%L',tbl,c.n,v,row_id));
      EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tbl) INTO after USING row_id;
      IF after->c.n IS DISTINCT FROM before->c.n AND c.n NOT IN ('updated_at') THEN hit := hit||c.n; END IF;
      RAISE EXCEPTION 'undo';
    EXCEPTION WHEN raise_exception THEN NULL; END;
  END LOOP;
  RETURN array_to_string(hit,',');
END $$;
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,amount_due,confirmed_date,confirmed_time)
 VALUES ('20000000-0000-0000-0000-0000000000f1',:stu,:paid,'time_confirmed','pending',500,current_date+2,'10:00'),
        ('20000000-0000-0000-0000-0000000000f2',:stu,:paid,'time_confirmed','paid',500,current_date+2,'10:00');
INSERT INTO chat_messages (id,booking_request_id,sender_id,message) VALUES ('60000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000f2',:stu,'hi');
SELECT t.is('student changes on a booking', t.writable('student','booking_requests','20000000-0000-0000-0000-0000000000f1'), '');
SELECT t.is('mentor changes on an unpaid booking', t.writable('paidmentor','booking_requests','20000000-0000-0000-0000-0000000000f1'), 'confirmed_date,confirmed_time');
SELECT t.is('mentor changes on a paid booking', t.writable('paidmentor','booking_requests','20000000-0000-0000-0000-0000000000f2'), 'confirmed_date,confirmed_time,meet_link');
SELECT t.is('sender changes on a message', t.writable('student','chat_messages','60000000-0000-0000-0000-000000000001'), '');
SELECT t.is('recipient changes on a message', t.writable('paidmentor','chat_messages','60000000-0000-0000-0000-000000000001'), 'read_at');
SELECT t.is('student changes on a registration', t.writable('student','session_registrations',(SELECT id FROM session_registrations WHERE user_id=:stu LIMIT 1)), 'phone,question_for_speaker');
SELECT t.is('student changes on a report', t.writable('student','session_reports',(SELECT id FROM session_reports WHERE reported_by=:stu LIMIT 1)), '');
SELECT t.is('student changes on a suggestion', t.writable('student','topic_suggestions',(SELECT id FROM topic_suggestions WHERE user_id=:stu LIMIT 1)), '');
SELECT t.is('student changes on their rating', t.writable('student','session_ratings',(SELECT id FROM session_ratings WHERE rated_by=:stu LIMIT 1)), 'rating,review');
SELECT t.is('protected fields a paid, approved mentor can change',
  (SELECT string_agg(x,',') FROM unnest(string_to_array(t.writable('paidmentor','mentors',:paid),',')) x WHERE x IN
   ('id','user_id','application_status','verified','is_paid','rating','is_archived','review_note','reviewed_at','reviewed_by','college_name','institution_other',
    'govt_id_url','student_id_front_url','student_id_back_url','linkedin_url','pricing','session_durations','free_intro_session','last_edited_fields','profile_updated_at','profile_photo_url')), NULL::text);
SELECT t.act('paidmentor',$$UPDATE mentors SET branch='Medicine', mentor_tag='AIR 1', upi_id='new@upi' WHERE user_id=auth.uid()$$);
SELECT t.is('changed claims reach the admin log',(SELECT ARRAY['Branch','Mentor Tag','Payout Details'] <@ last_edited_fields FROM mentors WHERE id=:paid),true);

-- Sixth audit ----------------------------------------------------------------------------------
SELECT t.blocked('student reads our commission','student','SELECT platform_fee, mentor_payout FROM booking_requests','permission');
SELECT t.blocked('payout reference','paidmentor','SELECT payout_reference FROM booking_requests','permission');
SELECT t.blocked('student''s payment ID','paidmentor','SELECT razorpay_payment_id FROM booking_requests','permission');
SELECT t.blocked('new requests handing back everything','student',$$UPDATE booking_requests SET status='x' RETURNING *$$,'permission');
-- Keep in step with BOOKING_COLUMNS in src/lib/bookings.ts
SELECT t.allowed('what the pages need','student','SELECT id, student_id, mentor_id, status, payment_status, initial_message, confirmed_date, confirmed_time, confirmed_duration_minutes, requested_duration_minutes, amount_due, is_free_intro, meet_link, payment_due_at, expires_at, created_at, updated_at, student_outcome, mentor_outcome, needs_review FROM booking_requests');
UPDATE booking_requests SET payout_status='pending', mentor_payout=400 WHERE id IN ('20000000-0000-0000-0000-0000000000f1','20000000-0000-0000-0000-0000000000f2');
\set f1 '\'20000000-0000-0000-0000-0000000000f1\''
SELECT t.allowed('admin lists payouts','admin','SELECT * FROM admin_list_payouts()');
SELECT t.blocked('pay out before the session took place','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000f2'::uuid],'UTR1')$$,'completed');
UPDATE booking_requests SET status='completed' WHERE id IN ('20000000-0000-0000-0000-0000000000f1','20000000-0000-0000-0000-0000000000f2');
SELECT t.blocked('pay out a session nobody paid for','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000f1'::uuid],'UTR1')$$,'completed');
SELECT t.blocked('no reference','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000f2'::uuid],' ')$$,'reference');
SELECT t.allowed('admin marks a payout','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000f2'::uuid],'UTR1')$$);
SELECT t.blocked('same payout twice','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000f2'::uuid],'UTR2')$$,'completed');
SELECT t.is('first reference kept',(SELECT payout_reference FROM booking_requests WHERE id='20000000-0000-0000-0000-0000000000f2'),'UTR1'::text);
-- Unpaid seats and paid records
INSERT INTO workshop_sessions (id,title,session_date,start_time,duration_minutes,access_type,price_amount,capacity,status) VALUES
 ('30000000-0000-0000-0000-0000000000c7','One seat',current_date+2,'18:00',60,'paid_for_all',49900,1,'upcoming');
\set seat 'INSERT INTO session_registrations (session_id,user_id,full_name) VALUES (\'30000000-0000-0000-0000-0000000000c7\',auth.uid(),\'N\')'
SELECT t.allowed('takes the seat','student',:'seat');
SELECT t.blocked('seat is held while paying','other',:'seat','full');
SELECT t.act('student',$$UPDATE session_registrations SET seat_held_at=now()+interval '9 years'$$);
UPDATE session_registrations SET seat_held_at=now()-interval '31 minutes' WHERE session_id='30000000-0000-0000-0000-0000000000c7' AND seat_held_at < now()+interval '1 day';
SELECT t.allowed('unpaid seat is free again after half an hour','other',:'seat');
SELECT t.is('count shows one seat taken',(SELECT registered FROM workshop_registration_counts() WHERE session_id='30000000-0000-0000-0000-0000000000c7'),1::bigint);
SELECT t.blocked('visitors hold seats','student','SELECT hold_workshop_seat(gen_random_uuid())','permission');
SELECT t.is('latecomer cannot pay for a taken seat',(SELECT hold_workshop_seat(id) FROM session_registrations WHERE session_id='30000000-0000-0000-0000-0000000000c7' AND user_id=:stu),false);
SELECT t.is('holder can pay',(SELECT hold_workshop_seat(id) FROM session_registrations WHERE session_id='30000000-0000-0000-0000-0000000000c7' AND user_id<>:stu),true);
UPDATE session_registrations SET payment_status='paid', seat_held_at=now()-interval '9 days' WHERE session_id='30000000-0000-0000-0000-0000000000c7' AND user_id<>:stu;
SELECT t.is('paid seat stays taken',(SELECT registered FROM workshop_registration_counts() WHERE session_id='30000000-0000-0000-0000-0000000000c7'),1::bigint);
SELECT t.blocked('delete a workshop people paid for','admin',$$DELETE FROM workshop_sessions WHERE id='30000000-0000-0000-0000-0000000000c7'$$,'paid');

-- Fourth audit ----------------------------------------------------------------------------------
-- Which columns does a new row keep from the browser? Tries each one by itself.
CREATE FUNCTION t.insertable(who text, tbl text, base jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c record; v jsonb; row jsonb; plain jsonb; hit text[] := '{}'; r text; nid uuid := '70000000-0000-0000-0000-000000000001';
BEGIN
  FOR c IN SELECT '' AS n, '' AS u UNION ALL SELECT column_name, udt_name FROM information_schema.columns WHERE table_schema='public' AND table_name=tbl AND column_name <> 'id' ORDER BY 1 LOOP
    CONTINUE WHEN base ? c.n;
    v := CASE WHEN c.u IN ('text','varchar') THEN '"paid"' WHEN c.u='bool' THEN 'true' WHEN c.u IN ('int4','int8','numeric','float8') THEN '5'
      WHEN c.u='uuid' THEN '"00000000-0000-0000-0000-000000000004"' WHEN c.u='date' THEN '"2031-01-01"' WHEN c.u='time' THEN '"03:03"'
      WHEN c.u='timestamptz' THEN '"2031-01-01"' WHEN c.u='jsonb' THEN '["x"]' WHEN c.u='_text' THEN '["x"]' ELSE 'null' END::jsonb;
    BEGIN
      row := base || jsonb_build_object('id',nid) || CASE WHEN c.n='' THEN '{}' ELSE jsonb_build_object(c.n,v) END;
      r := t.act(who, format('INSERT INTO public.%I (%s) SELECT %1$s_x.* FROM (SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, %3$L)) %1$s_x',
        tbl, (SELECT string_agg(quote_ident(k),',') FROM jsonb_object_keys(row) k), row));
      EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tbl) INTO row USING nid;
      IF c.n='' THEN plain := row; IF row IS NULL THEN hit := hit||('BASE FAILED '||r); END IF;
      ELSIF row->c.n IS NOT NULL AND row->c.n IS DISTINCT FROM plain->c.n AND row->>c.n LIKE '%'||trim(both '"[]' from v::text)||'%' THEN hit := hit||c.n; END IF;
      RAISE EXCEPTION 'undo';
    EXCEPTION WHEN raise_exception THEN NULL; END;
  END LOOP;
  RETURN array_to_string(hit,',');
END $$;
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-0000000000e1','fresh@x.in');
SELECT t.is('student sets on a new booking', t.insertable('fresh','booking_requests',jsonb_build_object('student_id','00000000-0000-0000-0000-0000000000e1','mentor_id','10000000-0000-0000-0000-000000000002')), 'initial_message,requested_duration_minutes');
SELECT t.is('reporter sets on a new report', t.insertable('student','session_reports','{"reported_by":"00000000-0000-0000-0000-000000000003","booking_request_id":"20000000-0000-0000-0000-0000000000f2","reason":"r"}'), 'details');
SELECT t.is('visitor sets on a new suggestion', t.insertable('other','topic_suggestions','{"user_id":"00000000-0000-0000-0000-000000000004","title":"r","status":"new"}'), '');
INSERT INTO workshop_sessions (id,title,session_date,start_time,duration_minutes,access_type,status) VALUES ('30000000-0000-0000-0000-0000000000d1','Free',current_date+2,'18:00',60,'free_for_all','upcoming');
SELECT t.is('visitor sets on a new registration', t.insertable('other','session_registrations','{"user_id":"00000000-0000-0000-0000-000000000004","session_id":"30000000-0000-0000-0000-0000000000d1"}'), 'full_name,phone,question_for_speaker,year_or_class');
SELECT t.allowed('mentor goes online','mentor',$$UPDATE mentors SET is_online=true, last_online_at='2040-01-01' WHERE id='10000000-0000-0000-0000-000000000002'$$);
SELECT t.is('online time is ours',(SELECT last_online_at <= now() FROM mentors WHERE id=:free),true);
-- One badly shaped profile must not break the page that lists all of them
SELECT t.blocked('durations as an object','mentor',$$UPDATE mentors SET session_durations='{"a":1}'$$,'list');
SELECT t.blocked('durations with an object inside','mentor',$$UPDATE mentors SET session_durations='[{"a":1}]'$$,'list');
SELECT t.blocked('empty entry in a list','mentor',$$UPDATE mentors SET areas_of_expertise=ARRAY[NULL,'x']$$,'list');
SELECT t.blocked('list in a list','mentor',$$UPDATE mentors SET achievements='{{a,b},{c,d}}'$$,'list');
SELECT t.blocked('prices as a list','mentor',$$UPDATE mentors SET pricing='[1]'$$,'price');
SELECT t.blocked('price as an object','mentor',$$UPDATE mentors SET pricing='{"30 min":{"a":1}}'$$,'price');
SELECT t.blocked('negative price','mentor',$$UPDATE mentors SET pricing='{"30 min":"-5"}'$$,'price');
SELECT t.blocked('no name','mentor',$$UPDATE mentors SET full_name=' '$$,'name');
SELECT t.blocked('no name on a new application','fresh',$$INSERT INTO mentors (user_id) VALUES (auth.uid())$$,'name');
SELECT t.allowed('a normal edit','mentor',$$UPDATE mentors SET session_durations='["15 min","30 min"]', pricing='{"15 min":"","30 min":"499.50"}', areas_of_expertise=ARRAY['Coding'], achievements=NULL, goals='{}' WHERE id='10000000-0000-0000-0000-000000000002'$$);
INSERT INTO polls (id,question,status) VALUES ('40000000-0000-0000-0000-0000000000e1','Q','active');
INSERT INTO poll_options (id,poll_id,label) VALUES ('41000000-0000-0000-0000-0000000000e1','40000000-0000-0000-0000-0000000000e1','A');
INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES ('40000000-0000-0000-0000-0000000000e1','41000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e1');
UPDATE polls SET status='closed' WHERE id='40000000-0000-0000-0000-0000000000e1';
SELECT t.blocked('take a vote out of a closed poll','fresh',$$DELETE FROM poll_votes WHERE user_id=auth.uid()$$);
UPDATE polls SET status='active' WHERE id='40000000-0000-0000-0000-0000000000e1';
SELECT t.allowed('withdraw a vote while the poll is open','fresh',$$DELETE FROM poll_votes WHERE user_id=auth.uid()$$);
INSERT INTO session_ratings (booking_request_id,mentor_id,rated_by,rating) VALUES ('20000000-0000-0000-0000-0000000000f2',:paid,:stu,5) ON CONFLICT DO NOTHING;
SELECT t.blocked('rating of 99','student',$$UPDATE session_ratings SET rating=99 WHERE booking_request_id='20000000-0000-0000-0000-0000000000f2'$$,'check');
SELECT t.blocked('rating of nothing','student',$$UPDATE session_ratings SET rating=NULL WHERE booking_request_id='20000000-0000-0000-0000-0000000000f2'$$,'null');
SELECT t.allowed('change own rating','student',$$UPDATE session_ratings SET rating=4 WHERE booking_request_id='20000000-0000-0000-0000-0000000000f2'$$);

-- Fifth audit -----------------------------------------------------------------------------------
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-0000000000d2','payer@x.in');
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,amount_due,confirmed_date,confirmed_time,confirmed_duration_minutes)
 VALUES ('20000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000d2',:paid,'time_confirmed','paid',500,current_date-1,'10:00',30);
SELECT t.allowed('student reports a no-show','payer',$$SELECT confirm_session_outcome('20000000-0000-0000-0000-0000000000d1',false)$$);
SELECT t.act('paidmentor',$$UPDATE booking_requests SET confirmed_date=current_date+20, confirmed_time='10:00' WHERE id='20000000-0000-0000-0000-0000000000d1'$$);
SELECT t.is('mentor cannot erase a no-show report by moving the date',(SELECT coalesce(student_outcome,'-')||needs_review||(confirmed_date<current_date) FROM booking_requests WHERE id='20000000-0000-0000-0000-0000000000d1'),'not_happenedtruetrue'::text);
-- Nobody has answered yet, but the time has come and gone
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,amount_due,confirmed_date,confirmed_time,confirmed_duration_minutes)
 VALUES ('20000000-0000-0000-0000-0000000000d4','00000000-0000-0000-0000-0000000000d2',:paid,'time_confirmed','paid',500,current_date-3,'10:00',30);
SELECT t.act('paidmentor',$$UPDATE booking_requests SET confirmed_date=current_date+300 WHERE id='20000000-0000-0000-0000-0000000000d4'$$);
SELECT t.is('a paid session cannot be pushed far away',(SELECT confirmed_date<current_date FROM booking_requests WHERE id='20000000-0000-0000-0000-0000000000d4'),true);
SELECT t.allowed('moving a paid session by a week is fine','paidmentor',$$UPDATE booking_requests SET confirmed_date=current_date+7 WHERE id='20000000-0000-0000-0000-0000000000d4'$$);
-- A payment for which nobody had set the commission
INSERT INTO booking_requests (id,student_id,mentor_id,status,payment_status,amount_due,confirmed_date,confirmed_time,payout_status)
 VALUES ('20000000-0000-0000-0000-0000000000d3','00000000-0000-0000-0000-0000000000d2',:paid,'completed','paid',500,current_date-1,'10:00','pending');
SELECT t.blocked('payout of an unknown amount','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000d3']::uuid[],'UTR9')$$,'commission');
INSERT INTO mentor_payout_settings (mentor_id,commission_percent) VALUES (:paid,20) ON CONFLICT (mentor_id) DO UPDATE SET commission_percent=20;
SELECT t.is('setting the commission works out the payout',(SELECT mentor_payout||'/'||platform_fee FROM booking_requests WHERE id='20000000-0000-0000-0000-0000000000d3'),'400.00/100.00'::text);
UPDATE mentor_payout_settings SET commission_percent=50 WHERE mentor_id=:paid;
SELECT t.is('a later commission leaves old payouts alone',(SELECT mentor_payout::numeric FROM booking_requests WHERE id='20000000-0000-0000-0000-0000000000d3'),400::numeric);
SELECT t.blocked('commission above 100','admin',$$UPDATE mentor_payout_settings SET commission_percent=150$$,'commission');
SELECT t.allowed('payout with a known amount','admin',$$SELECT admin_mark_payouts(ARRAY['20000000-0000-0000-0000-0000000000d3']::uuid[],'UTR9')$$);
-- A mentor an admin has hidden
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-0000000000d6','hidden@x.in');
INSERT INTO mentors (id,user_id,full_name,application_status,verified,is_archived) VALUES ('10000000-0000-0000-0000-0000000000d6','00000000-0000-0000-0000-0000000000d6','Hidden','approved',true,true);
INSERT INTO booking_requests (student_id,mentor_id,status) VALUES ('00000000-0000-0000-0000-0000000000d2','10000000-0000-0000-0000-0000000000d6','completed');
SELECT t.blocked('visitor opens a hidden profile','anon',$$SELECT 1 FROM mentors_public WHERE id='10000000-0000-0000-0000-0000000000d6'$$);
SELECT t.blocked('another student opens a hidden profile','other',$$SELECT 1 FROM mentors_public WHERE id='10000000-0000-0000-0000-0000000000d6'$$);
SELECT t.allowed('their own student still sees the name','payer',$$SELECT 1 FROM mentors_public WHERE id='10000000-0000-0000-0000-0000000000d6'$$);
SELECT t.allowed('admin still sees it','admin',$$SELECT 1 FROM mentors_public WHERE id='10000000-0000-0000-0000-0000000000d6'$$);
SELECT t.allowed('shown mentors stay public','anon',$$SELECT 1 FROM mentors_public WHERE id='10000000-0000-0000-0000-000000000002'$$);
-- Records of who used the assistant are not kept for ever
INSERT INTO private.ai_usage (user_id,feature,day) VALUES ('00000000-0000-0000-0000-0000000000d6','mentor-genie',current_date-60),('00000000-0000-0000-0000-0000000000d6','mentor-genie',current_date);
SELECT private.run_cleanup();
SELECT t.is('old usage is deleted, today stays',(SELECT count(*) FROM private.ai_usage WHERE user_id='00000000-0000-0000-0000-0000000000d6'),1::bigint);

-- Roles: users, mentors and admins ----------------------------------------------------------------
INSERT INTO workshop_sessions (id,title,session_date,start_time,duration_minutes,access_type,status) VALUES ('30000000-0000-0000-0000-0000000000c1','Role',current_date+3,'18:00',60,'free_for_all','upcoming');
INSERT INTO speakers (id,full_name,is_published) VALUES ('31000000-0000-0000-0000-0000000000c1','S',true);
INSERT INTO polls (id,question,status) VALUES ('40000000-0000-0000-0000-0000000000c1','Role?','active');
INSERT INTO poll_options (id,poll_id,label) VALUES ('41000000-0000-0000-0000-0000000000c1','40000000-0000-0000-0000-0000000000c1','A');
INSERT INTO resource_videos (id,title,url) VALUES ('50000000-0000-0000-0000-0000000000c1','V','https://a.b/c');
DO $$
DECLARE who text; a text[]; r text;
BEGIN
  FOREACH who IN ARRAY ARRAY['anon','student','mentor'] LOOP
    FOREACH a SLICE 1 IN ARRAY ARRAY[
      ['workshop_sessions','(title,status,access_type,session_date,start_time,duration_minutes) VALUES (''x'',''upcoming'',''free_for_all'',current_date+2,''18:00'',60)','title=''x'''],
      ['polls','(question,status) VALUES (''x'',''active'')','question=''x'''], ['poll_options','(poll_id,label) VALUES (''40000000-0000-0000-0000-0000000000c1'',''x'')','label=''x'''],
      ['speakers','(full_name,is_published) VALUES (''x'',true)','full_name=''x'''], ['resource_videos','(title,url) VALUES (''x'',''https://a.b/c'')','title=''x'''],
      ['mentor_payout_settings','(mentor_id,commission_percent) VALUES (gen_random_uuid(),0)','commission_percent=0'], ['admins','(user_id) VALUES (auth.uid())','user_id=auth.uid()'],
      ['mentor_submissions','(mentor_id,kind,details,status) VALUES (''10000000-0000-0000-0000-000000000002'',''poll'',''{}'',''approved'')','status=''approved''']] LOOP
      PERFORM t.blocked(who||' creates in '||a[1], who, 'INSERT INTO '||a[1]||' '||a[2]);
      PERFORM t.blocked(who||' changes '||a[1], who, 'UPDATE '||a[1]||' SET '||a[3]);
      PERFORM t.blocked(who||' deletes from '||a[1], who, 'DELETE FROM '||a[1]);
    END LOOP;
  END LOOP;
  -- Every admin function, called by a mentor
  FOR r IN SELECT format('SELECT * FROM public.%I(%s)', p.proname, (SELECT string_agg('NULL::'||format_type(x,NULL),',') FROM unnest(p.proargtypes) x))
           FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'admin\_%' LOOP
    PERFORM t.blocked('mentor calls '||r,'mentor',r,'authorised'); PERFORM t.blocked('visitor calls '||r,'anon',r,'permission denied');
  END LOOP;
END $$;
-- What a mentor proposes
CREATE FUNCTION t.propose(kind text, d jsonb) RETURNS text LANGUAGE sql AS $$ SELECT format('SELECT submit_for_approval(%L,%L)',kind,d) $$;
CREATE FUNCTION t.talk(x jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('title','My talk','description','About','session_date',(current_date+5)::text,'start_time','18:00','duration_minutes',60)||x $$;
SELECT t.blocked('student proposes','student',t.propose('video','{"title":"x","url":"https://a.b/c"}'),'approved mentors');
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-0000000000c9','waiting@x.in');
INSERT INTO mentors (user_id,full_name) VALUES ('00000000-0000-0000-0000-0000000000c9','Waiting');
SELECT t.blocked('applicant proposes','waiting',t.propose('video','{"title":"x","url":"https://a.b/c"}'),'approved mentors');
SELECT t.blocked('hidden mentor proposes','hidden',t.propose('video','{"title":"x","url":"https://a.b/c"}'),'approved mentors');
SELECT t.blocked('visitor proposes','anon',t.propose('video','{"title":"x","url":"https://a.b/c"}'),'permission denied');
SELECT t.blocked('script link','mentor',t.propose('video','{"title":"x","url":"javascript:alert(1)"}'),'https');
SELECT t.blocked('title as a list','mentor',t.propose('video','{"title":["x"],"url":"https://a.b/c"}'),'Title');
SELECT t.blocked('no title','mentor',t.propose('video','{"title":" ","url":"https://a.b/c"}'),'required');
SELECT t.blocked('unknown kind','mentor',t.propose('admin','{}'),'Choose');
SELECT t.blocked('nothing filled in','mentor','SELECT submit_for_approval(''video'',NULL)','form');
SELECT t.blocked('session in the past','mentor',t.propose('session',t.talk('{"session_date":"2020-01-01"}')),'passed');
SELECT t.blocked('impossible date','mentor',t.propose('session',t.talk('{"session_date":"2027-02-31"}')),'valid date');
SELECT t.blocked('session without end','mentor',t.propose('session',t.talk('{"duration_minutes":9999}')),'60 or 90');
SELECT t.blocked('no seats','mentor',t.propose('session',t.talk('{"capacity":0}')),'seats');
SELECT t.blocked('unsafe meeting link','mentor',t.propose('session',t.talk('{"meet_link":"http://x.y"}')),'https');
SELECT t.blocked('poll with one answer','mentor',t.propose('poll','{"question":"Q","options":["a"," "]}'),'between 2 and 8');
SELECT t.blocked('poll with twin answers','mentor',t.propose('poll','{"question":"Q","options":["a","A"]}'),'same');
SELECT t.blocked('poll with objects','mentor',t.propose('poll','{"question":"Q","options":[{"a":1},"b"]}'),'answers');
SELECT t.allowed('propose a session','mentor',t.propose('session',t.talk('{"price_amount":99900,"access_type":"paid_for_all","status":"live","speaker_id":"x"}')));
SELECT t.allowed('propose a video','mentor',t.propose('video','{"title":"My video","url":"https://youtu.be/dQw4w9WgXcQ"}'));
SELECT t.allowed('propose a poll','mentor',t.propose('poll','{"question":"My poll?","options":["b","a"]}'));
SELECT t.is('nothing is public yet',(SELECT count(*) FROM workshop_sessions WHERE title='My talk')+(SELECT count(*) FROM resource_videos WHERE title='My video')+(SELECT count(*) FROM polls WHERE question='My poll?'),0::bigint);
SELECT t.is('no price or status slips in',(SELECT string_agg(k,',' ORDER BY k) FROM mentor_submissions, jsonb_object_keys(details) k WHERE kind='session'),'capacity,description,duration_minutes,meet_link,session_date,start_time,title'::text);
SELECT t.allowed('mentor sees own proposals','mentor','SELECT * FROM mentor_submissions');
SELECT t.blocked('another mentor sees them','paidmentor','SELECT * FROM mentor_submissions');
SELECT t.blocked('student sees them','student','SELECT * FROM mentor_submissions');
SELECT t.blocked('another mentor withdraws one','paidmentor',format('SELECT withdraw_submission(%L)',(SELECT id FROM mentor_submissions WHERE kind='poll')),'no longer');
SELECT t.blocked('mentor approves own','mentor',format('SELECT admin_review_submission(%L,true)',(SELECT id FROM mentor_submissions WHERE kind='poll')),'authorised');
SELECT t.blocked('reject without a reason','admin',format('SELECT admin_review_submission(%L,false)',(SELECT id FROM mentor_submissions WHERE kind='poll')),'what to change');
SELECT t.allowed('admin approves '||kind,'admin',format('SELECT admin_review_submission(%L,true)',id)) FROM mentor_submissions;
SELECT t.is('session published, free, with its host',(SELECT w.status||w.access_type||w.price_amount||s.full_name FROM workshop_sessions w JOIN speakers s ON s.id=w.speaker_id WHERE w.title='My talk'),'upcomingfree_for_all0'||(SELECT full_name FROM mentors WHERE id=:free));
SELECT t.is('poll published in order',(SELECT string_agg(o.label,',' ORDER BY o.sort_order) FROM polls p JOIN poll_options o ON o.poll_id=p.id WHERE p.question='My poll?'),'b,a'::text);
SELECT t.allowed('visitor sees the video','anon',$$SELECT 1 FROM resource_videos WHERE title='My video' AND speaker_name IS NOT NULL$$);
SELECT t.blocked('approve twice','admin',format('SELECT admin_review_submission(%L,true)',(SELECT id FROM mentor_submissions WHERE kind='poll')),'already');
SELECT t.blocked('withdraw after approval','mentor',format('SELECT withdraw_submission(%L)',(SELECT id FROM mentor_submissions WHERE kind='poll')),'no longer');
SELECT t.act('mentor',t.propose('session',t.talk('{"title":"Second"}')));
SELECT t.allowed('second session approved','admin',format('SELECT admin_review_submission(%L,true)',(SELECT id FROM mentor_submissions WHERE details->>'title'='Second')));
SELECT t.is('one speaker page per mentor',(SELECT count(*) FROM speakers WHERE mentor_id=:free),1::bigint);
SELECT t.act('mentor',t.propose('video',jsonb_build_object('title','n'||n,'url','https://a.b/c'))) FROM generate_series(1,5) n;
SELECT t.blocked('sixth waiting proposal','mentor',t.propose('video','{"title":"n6","url":"https://a.b/c"}'),'5 proposals');
SELECT t.allowed('withdraw one','mentor',format('SELECT withdraw_submission(%L)',(SELECT id FROM mentor_submissions WHERE details->>'title'='n1')));
SELECT t.allowed('admin rejects one','admin',format('SELECT admin_review_submission(%L,false,%L)',(SELECT id FROM mentor_submissions WHERE details->>'title'='n2'),'Too short'));
SELECT t.act('mentor',t.propose('video','{"title":"n7","url":"https://a.b/c"}'));
SELECT t.blocked('eleventh proposal in a day','mentor',t.propose('video','{"title":"n8","url":"https://a.b/c"}'),'10 proposals');
-- Admins can manage everything
SELECT t.allowed('student reports an issue','student',$$INSERT INTO session_reports (booking_request_id,reported_by,reason) SELECT id,auth.uid(),'other' FROM booking_requests WHERE student_id=auth.uid() AND status='completed' LIMIT 1$$);
SELECT t.allowed('admin reads issue reports','admin',$$SELECT 1 FROM session_reports WHERE reported_by<>auth.uid()$$);
SELECT t.allowed('admin answers an issue report','admin',$$UPDATE session_reports SET status='reviewing'$$);
SELECT t.blocked('student closes a report','student',$$UPDATE session_reports SET status='resolved_refunded'$$);
SELECT t.allowed('admin reads '||x,'admin','SELECT 1 FROM '||x) FROM unnest(ARRAY['mentors','chat_messages','session_ratings','session_registrations','topic_suggestions','speakers','workshop_sessions','polls','poll_options','poll_votes','mentor_payout_settings','resource_videos','mentor_submissions']) x;
SELECT t.allowed('admin creates in '||x[1],'admin','INSERT INTO '||x[1]||' '||x[2]) FROM (VALUES (ARRAY['speakers','(full_name) VALUES (''y'')']),(ARRAY['polls','(question,status) VALUES (''y'',''active'')']),(ARRAY['resource_videos','(title,url) VALUES (''y'',''https://a.b/c'')'])) v(x);
SELECT t.blocked('not even an admin votes for others','admin',$$INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES ('40000000-0000-0000-0000-0000000000c1','41000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000003')$$);
SELECT t.blocked('not even an admin writes as somebody else','admin',$$INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('20000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-000000000003','x')$$);

DO $$
DECLARE r record; bad int := 0; n int;
BEGIN
  FOR r IN SELECT * FROM t.results WHERE NOT ok OR ok IS NULL LOOP bad := bad + 1; RAISE NOTICE 'FAIL: % (%)', r.name, r.detail; END LOOP;
  SELECT count(*) INTO n FROM t.results;
  RAISE NOTICE '%: % checks, % failed', CASE WHEN bad = 0 THEN 'ALL PASSED' ELSE 'FAILED' END, n, bad;
END $$;
