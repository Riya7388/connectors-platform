# Sourced by run.sh once the database is up: the same call, 20 times at the same moment.
q() { psql -h "$DIR" -U postgres -qtA "$@" 2>&1; }
as() { echo "BEGIN; SELECT set_config('request.jwt.claim.sub','$1',true); SET LOCAL ROLE authenticated; $2; COMMIT;"; }
storm() { for i in $(seq 20); do q -c "$1" >/dev/null & done; wait; }
S1=00000000-0000-0000-0000-0000000000a1 M1=10000000-0000-0000-0000-0000000000a2 W1=30000000-0000-0000-0000-0000000000a1
q -c "INSERT INTO auth.users (id,email) SELECT ('00000000-0000-0000-0000-0000000000'||lpad(to_hex(i),2,'0'))::uuid, 'race'||i||'@x.in' FROM generate_series(161,190) i;
  INSERT INTO mentors (id,user_id,full_name,application_status,verified) VALUES ('$M1','00000000-0000-0000-0000-0000000000a2','R','approved',true);
  INSERT INTO workshop_sessions (id,title,session_date,start_time,duration_minutes,access_type,capacity,status) VALUES ('$W1','R',current_date+2,'18:00',60,'free_for_all',3,'upcoming');
  INSERT INTO polls (id,question,status) VALUES ('$W1','R','active'); INSERT INTO poll_options (id,poll_id,label) VALUES ('$W1','$W1','r')"
storm "$(as $S1 "INSERT INTO booking_requests (student_id,mentor_id) VALUES (auth.uid(),'$M1')")"
storm "$(as $S1 "INSERT INTO poll_votes (poll_id,option_id,user_id) VALUES ('$W1','$W1',auth.uid())")"
storm "$(as $S1 "INSERT INTO mentors (user_id,full_name) VALUES (auth.uid(),'Twice')")"
B1=$(q -c "UPDATE booking_requests SET status='accepted' WHERE student_id='$S1' RETURNING id")
storm "$(as $S1 "INSERT INTO chat_messages (booking_request_id,sender_id,message) VALUES ('$B1',auth.uid(),'hi')")"
for i in $(seq 163 182); do q -c "$(as 00000000-0000-0000-0000-0000000000$(printf %02x "$i") "INSERT INTO session_registrations (session_id,user_id,full_name) VALUES ('$W1',auth.uid(),'N')")" >/dev/null & done; wait
got=$(q -c "SELECT (SELECT count(*) FROM booking_requests WHERE student_id='$S1'), (SELECT count(*) FROM poll_votes WHERE user_id='$S1'), (SELECT count(*) FROM mentors WHERE user_id='$S1'), (SELECT count(*) FROM session_registrations WHERE session_id='$W1'), (SELECT count(*) FROM chat_messages WHERE booking_request_id='$B1')")
[ "$got" = "1|1|1|3|10" ] && echo "ALL PASSED: 100 simultaneous calls" || { echo "FAILED: requests|votes|applications|seats|messages = $got, want 1|1|1|3|10"; exit 1; }
