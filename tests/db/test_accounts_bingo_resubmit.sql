\set ON_ERROR_STOP 0
reset request.jwt.claim.sub;
set role anon;
\echo == secrets/sessions unreadable; old functions gone
select * from player_secrets; select * from player_sessions;
select submit_visit('11111111-1111-1111-1111-111111111111','x','eeeeeeee-0000-0000-0000-0000000000a1','{}','[]');
\echo == enter: new nickname -> status new; create; duplicate case-insensitive -> wrong PIN; claim legacy
select player_enter('Ayla', '123400') ->> 'status' as s1;
select player_enter('Ayla', '123400', true) ->> 'status' as s2;
select player_enter('  AYLA ', '999900') ->> 'error' as wrong_pin;
select player_enter('ayla', '123400') ->> 'status' as s3;
select player_enter('Vish', '432100') ->> 'status' as legacy_claim;
select player_enter('Vish', '000000') ->> 'ok' as other_cant_steal;
select player_enter('Bad', '12a4') ->> 'error' as bad_pin;
\echo == A4 lockout after 5 wrong
select count(*) filter (where (player_enter('Ayla','000000')->>'ok')::bool) from generate_series(1,5);
select player_enter('Ayla', '123400') ->> 'error' as locked_even_with_right_pin;
reset role;
update player_secrets set locked_until = null where player_id = (select id from players where nickname='Ayla');
set role anon;
\echo == token flows
select (player_enter('Ayla','123400')->>'token')::uuid as tok \gset
select player_rename(:'tok', 'vish') ->> 'error' as rename_taken;
select player_rename(:'tok', 'Ayla B') ->> 'nickname' as renamed;
\echo == bad token rejected
select submit_visit('00000000-0000-0000-0000-000000000000','eeeeeeee-0000-0000-0000-0000000000a2','{"restaurant_name":"X"}','[{"name":"a","count":1,"final_rating":3}]');
\echo == bingo lock validation
select bingo_lock_board(:'tok', array[1,2,3]);
select bingo_lock_board(:'tok', array[1,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15]);
select bingo_lock_board(:'tok', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,99]);
select cardinality(numbers) from bingo_lock_board(:'tok', array[64,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
select bingo_lock_board(:'tok', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,17]);
reset role;
update bingo_challenges set requires_dumpling = true where number = 64;  -- square 0 needs a dumpling
set role anon;
\echo == B8: requires_dumpling square cannot be marked directly; dumpling log completes it
select bingo_mark(:'tok', 0, null, null);
select submit_visit(:'tok','eeeeeeee-0000-0000-0000-0000000000a3','{"restaurant_name":"Kirin"}','[{"name":"Pork XLB","count":6,"final_rating":5,"bingo_position":0},{"name":"Shumai","count":2,"final_rating":3}]') as visit \gset
select bingo_mark(:'tok', 1, null, 'ok') is not null as marked1;
select bingo_mark(:'tok', 2, null, null) is not null, bingo_mark(:'tok', 3, null, null) is not null;
select nickname, total_dumplings, unique_dumplings from leaderboard where nickname='Ayla B';
select completed, bingos from bingo_standings where nickname='Ayla B';
\echo == edit before denial -> allowed since 009 (returns the visit id)
select edit_visit(:'tok', :'visit', '{"restaurant_name":"Kirin"}', '[{"name":"x","count":1,"final_rating":1}]');
reset role;
\echo == admin denies the visit -> dumplings 0, linked square stops counting (bingos 0, completed 3)
set role authenticated; set request.jwt.claim.sub='99999999-9999-9999-9999-999999999999';
-- since 006: admin also needs an approved device (enrollment is open in tests)
select admin_register_device('test-device-0123456789abcdef0123456789ab', 'test') is not null as device_ok;
select set_config('request.headers', '{"x-admin-device":"test-device-0123456789abcdef0123456789ab"}', false) is not null;
update restaurant_visits set excluded = true where id = :'visit';
select total_dumplings from leaderboard where nickname='Ayla B';
select completed, bingos from bingo_standings where nickname='Ayla B';
reset role; reset request.jwt.claim.sub;
set role anon;
\echo == other player cannot edit it
select (player_enter('Ayla2','555500',true)->>'token')::uuid as tok2 \gset
select edit_visit(:'tok2', :'visit', '{"restaurant_name":"Kirin"}', '[{"name":"x","count":1,"final_rating":1}]');
\echo == owner resubmits (fewer dumplings, still linked) -> counts again, old entries replaced not deleted
select edit_visit(:'tok', :'visit', '{"restaurant_name":"Kirin (fixed)"}', '[{"name":"Pork XLB","count":4,"final_rating":5,"bingo_position":0}]') = :'visit' as same_id;
select total_dumplings, unique_dumplings from leaderboard where nickname='Ayla B';
select completed, bingos from bingo_standings where nickname='Ayla B';
select count(*) filter (where replaced) replaced, count(*) filter (where not replaced) current from dumpling_entries where visit_id = :'visit';
select restaurant_name, excluded, edited_at is not null as edited from restaurant_visits where id = :'visit';
reset role;
\echo == admin denies a plain bingo square; player re-marks -> counts again
set role authenticated; set request.jwt.claim.sub='99999999-9999-9999-9999-999999999999';
-- since 006: admin also needs an approved device (enrollment is open in tests)
select admin_register_device('test-device-0123456789abcdef0123456789ab', 'test') is not null as device_ok;
select set_config('request.headers', '{"x-admin-device":"test-device-0123456789abcdef0123456789ab"}', false) is not null;
update bingo_completions set excluded = true where position = 1 and player_id = (select id from players where nickname='Ayla B');
select completed from bingo_standings where nickname='Ayla B';
\echo == admin_set_pin + admin_rename, and anon cannot
select admin_set_pin((select id from players where nickname='Ayla B'), '777700');
select admin_rename_player((select id from players where nickname='Ayla B'), 'Ayla');
reset role; reset request.jwt.claim.sub;
set role anon;
select bingo_mark(:'tok', 1, null, 'again');
select (player_enter('Ayla','777700')->>'token')::uuid as tok \gset
select bingo_mark(:'tok', 1, null, 'again') is not null as remarked;
select completed from bingo_standings where nickname='Ayla';
select admin_set_pin((select id from players where nickname='Ayla'), '000000');
\echo == frozen: enter still works (can sign in before the game), submissions blocked
reset role; update app_settings set frozen = true, flip_at = null; set role anon;
select player_enter('Early','111100',true)->>'status' as early_signup;
select submit_visit(:'tok','eeeeeeee-0000-0000-0000-0000000000a9','{"restaurant_name":"Z"}','[{"name":"a","count":1,"final_rating":3}]');
reset role; update app_settings set frozen = false;
