\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
-- 012: PIN length (P1-P5). Inside a transaction, rolled back at the end.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
-- A pre-012 player: 4-digit hash, marked short exactly as the P3 backfill does.
insert into players(id, nickname) values ('ffffffff-0000-4000-8000-000000000001', 'Old Pin');
insert into player_secrets(player_id, pin_hash, pin_short) values ('ffffffff-0000-4000-8000-000000000001', extensions.crypt('1234', extensions.gen_salt('bf', 4)), true);
insert into players(id, nickname) values ('ffffffff-0000-4000-8000-000000000002', 'No Pin Yet');   -- legacy, no secret row
set local role anon;

\echo == P3 backfill on re-run: a pre-012-style row (hash, pin_short NULL) -> true; no-hash row -> false; set rows untouched
reset role;
alter table player_secrets alter column pin_short drop not null;
insert into players(id, nickname) values ('ffffffff-0000-4000-8000-000000000003', 'Backfill Hash'), ('ffffffff-0000-4000-8000-000000000004', 'Backfill None');
insert into player_secrets(player_id, pin_hash, pin_short) values ('ffffffff-0000-4000-8000-000000000003', 'x', null), ('ffffffff-0000-4000-8000-000000000004', null, null);
\i supabase/migrations/012_pin_min6.sql
select p.nickname, s.pin_short from player_secrets s join players p on p.id = s.player_id where p.nickname like 'Backfill%' or p.nickname = 'Old Pin' order by 1;
select count(*) as null_rows, (select is_nullable from information_schema.columns where table_name = 'player_secrets' and column_name = 'pin_short') as nullable from player_secrets where pin_short is null;
set local role anon;

\echo == P1 create with 4 or 5 digits -> errors; 13 digits -> error; 6 and 12 digits -> created
select player_enter('Short Four', '1234', true) ->> 'error' as four;
select player_enter('Short Five', '12345', true) ->> 'error' as five;
select player_enter('Too Long', '1234567890123', true) ->> 'error' as thirteen;
select player_enter('Six Digits', '123456', true) ->> 'status' as six, (player_enter('Twelve D', '123456789012', true) ->> 'status') as twelve;
\echo == P1 new account is not short: pin_upgrade false, writes allowed (rename ok)
select (player_enter('Six Digits', '123456') ->> 'pin_upgrade') as six_upgrade;
select (player_enter('Six Digits', '123456') ->> 'token') as tok6 \gset
select player_rename(:'tok6', 'Six Digits') ->> 'ok' as six_rename;

\echo == P1 legacy claim with 4 digits -> error; with 6 -> claimed
select player_enter('No Pin Yet', '4321') ->> 'error' as claim4;
select player_enter('No Pin Yet', '432100') ->> 'status' as claim6;

\echo == P2 old 4-digit PIN still signs in, flagged pin_upgrade=true; wrong 4-digit PIN -> wrong PIN
select player_enter('Old Pin', '9999') ->> 'error' as wrong;
select (player_enter('Old Pin', '1234') ->> 'pin_upgrade') as old_upgrade;
select (player_enter('Old Pin', '1234') ->> 'token') as tok \gset

\echo == P4 short-PIN player: every write blocked (rename, lock board, submit) with the PIN message
select player_rename(:'tok', 'Old Pin 2');
select bingo_lock_board(:'tok', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"X"}'::jsonb, '[]'::jsonb);
\echo == P4 status works with a short PIN -> true; message never says "sign in again" (checked above)
select player_pin_status(:'tok') ->> 'pin_upgrade' as status_before;

\echo == P1/P5 change to 5 digits -> error; to 6 -> ok, same session keeps working, status false
select player_change_pin(:'tok', '12345') ->> 'error' as change5;
select player_change_pin(:'tok', '246813') ->> 'ok' as change6;
select player_pin_status(:'tok') ->> 'pin_upgrade' as status_after;
select player_rename(:'tok', 'Old Pin') ->> 'ok' as rename_after;
\echo == after change: old 4-digit PIN is wrong, new PIN signs in with pin_upgrade false
select player_enter('Old Pin', '1234') ->> 'error' as old_now_wrong;
select (player_enter('Old Pin', '246813') ->> 'pin_upgrade') as new_upgrade;

\echo == bad tokens: status/change -> "Please sign in again."
select player_pin_status(gen_random_uuid());
select player_change_pin(gen_random_uuid(), '123456');
\echo == anon cannot call the unchecked helper directly -> permission denied
select public._player_from_token_any(:'tok');
reset role;
rollback;
