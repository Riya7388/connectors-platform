#!/usr/bin/env bash
# Applies every SQL file to a throwaway local Postgres and checks the security
# rules by attacking them as anon, student, mentor and admin.
# Needs only the Postgres server binaries. Never touches the live project.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}
DIR=$(mktemp -d)
AS=(); if [ "$(id -u)" = 0 ]; then chown postgres "$DIR"; AS=(runuser -u postgres --); fi
cleanup() { "${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
"${AS[@]}" "$BIN/initdb" -D "$DIR/data" -U postgres -A trust >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-c listen_addresses='' -k $DIR -c fsync=off" -l "$DIR/log" -w start >/dev/null
run() { psql -h "$DIR" -U postgres -v ON_ERROR_STOP=1 -q -o /dev/null "$@"; }

run -f tests/00_supabase_stub.sql -f tests/01_live_baseline.sql
export PGOPTIONS='-c client_min_messages=warning'
for f in setup_booking_schema add_requested_duration_minutes fix_rls_policies setup_payments_schema \
         multi_exam_schema_update exam_branches setup_branches_and_mentor_columns add_achievements_and_mentor_tags \
         add_bio_column add_goals_and_expertise_other add_online_and_availability_columns setup_notifications \
         setup_session_completion_and_rating; do run -f "$f.sql"; done
for f in migrations/*.sql; do run -f "$f"; done
for f in migrations/*.sql; do run -f "$f"; done   # running twice must be harmless
for f in setup_session_completion_and_rating setup_notifications fix_triggers; do   # must refuse to undo the migrations
  if run -f "$f.sql" 2>/dev/null; then echo "FAILED: $f.sql ran on top of the migrations"; exit 1; fi
done
PGOPTIONS='-c client_min_messages=notice' run -f tests/security_test.sql 2>&1 | sed -n 's/.*NOTICE:  //p; /ERROR/p; /CONTEXT/p' | tee "$DIR/out"
grep -q '^ALL PASSED' "$DIR/out"
. tests/race.sh
