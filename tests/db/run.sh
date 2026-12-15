#!/usr/bin/env bash
# Builds a throwaway Postgres DB that mimics Supabase (roles, auth.uid(), storage,
# realtime publication), applies schema.sql + every migration (twice, to prove
# re-runnability), then runs the invariant tests. Prints values, not pass/fail:
# compare with the expectations in each test's "==" headers.
#
# Needs a local Postgres you can reach as superuser. Defaults match the setup used
# so far; override with PGHOST/PGPORT/PGUSER. Example (WSL, one-time):
#   sudo apt install -y postgresql && sudo service postgresql start
#   sudo -u postgres createuser -s "$USER"
#   PGHOST=/var/run/postgresql PGUSER=$USER tests/db/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PGHOST:=/tmp}" "${PGPORT:=5432}" "${PGUSER:=postgres}"
DB=dumpling_test
export PGHOST PGPORT PGUSER
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>&1 | grep -v NOTICE || true
P="psql -q -d $DB -v ON_ERROR_STOP=1"
$P -f tests/db/supabase_stub.sql >/dev/null
for f in supabase/schema.sql supabase/migrations/0*.sql; do
  $P -f "$f" 2>&1 | grep -v NOTICE || true
  [[ "$f" == supabase/migrations/* ]] && { $P -f "$f" 2>&1 | grep -v NOTICE || true; }   # re-run must succeed
  echo "applied $f"
done
# Seed: a legacy player (no PIN), one admin user, game live.
$P -c "insert into players(id,nickname) values ('11111111-1111-1111-1111-111111111111','Vish')" \
   -c "insert into auth.users values ('99999999-9999-9999-9999-999999999999','me@x.com')" \
   -c "insert into admins values ('99999999-9999-9999-9999-999999999999')" \
   -c "update app_settings set frozen=false, flip_at=null"
run() { echo; echo "######## $1"; psql -d $DB -tA -f "$1" 2>&1 | grep -v "^CONTEXT\|.*NOTICE:\|^PL/pgSQL\|^SQL statement\|^SET\|^RESET\|^ALTER\|^CREATE\|^GRANT\|^BEGIN\|^ROLLBACK\|^DETAIL\|^UPDATE\|^LINE\|^HINT\|^INSERT\|^ \|^$" | sed "s#psql:$1:[0-9]*: ##"; }
run tests/db/test_accounts_bingo_resubmit.sql
# test_totals_pins_devices expects a player 'Form Tester' (PIN 246800) with a locked board.
psql -q -d $DB -c "set role anon" -c "select cardinality(numbers) from bingo_lock_board((player_enter('Form Tester','246800',true)->>'token')::uuid, array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])" >/dev/null
run tests/db/test_totals_pins_devices.sql
run tests/db/test_photo_thumbs.sql
run tests/db/test_game_window.sql
run tests/db/test_scoring.sql
run tests/db/test_edit_blur_clean.sql
run tests/db/test_pin_min6.sql
run tests/db/test_bingo_squares.sql
run tests/db/test_bingo_extras.sql
run tests/db/test_comments.sql
