\set ON_ERROR_STOP 0
update app_settings set frozen=false, flip_at=null, admin_enrollment_open=true;
\echo == T1 total matches leaderboard sum
select (select total_dumplings from site_totals) = (select sum(total_dumplings) from leaderboard) as total_ok, (select total_dumplings from site_totals) total;
\echo == P1 bingo pin
set role anon;
select (player_enter('Form Tester','246800')->>'token') as tok \gset
select bingo_mark(:'tok', 6, null, 'here', 37.7749, -122.4194, '123 Market St, San Francisco') is not null as pinned;
select bingo_mark(:'tok', 7, null, null, 37.7, null, null);
select bingo_mark(:'tok', 8, null, null) is not null as no_pin_ok;
select position, lat, lng, location_text from bingo_completions c join players p on p.id=c.player_id where p.nickname='Form Tester' and position in (6,8) order by position;
reset role;
\echo == D: admin user, no device header -> not admin
set role authenticated; set request.jwt.claim.sub='99999999-9999-9999-9999-999999999999';
select is_admin() as no_header;
\echo == enrollment open: register device A -> approved; header A -> admin
select admin_register_device('devA-0123456789abcdef0123456789abcdef', 'Vish laptop') ->> 'approved' as a_approved;
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', false) is not null;
select is_admin() as with_A;
\echo == lock enrollment (as approved admin), then device B -> pending, not admin
update app_settings set admin_enrollment_open = false returning admin_enrollment_open;
select admin_register_device('devB-0123456789abcdef0123456789abcdef', 'Stranger') ->> 'approved' as b_approved;
select set_config('request.headers', '{"x-admin-device":"devB-0123456789abcdef0123456789abcdef"}', false) is not null;
select is_admin() as with_B;
\echo == unapproved B cannot moderate, read devices, or reopen enrollment
update restaurant_visits set excluded = true;
select count(*) devices_visible_to_B from admin_devices;
update app_settings set admin_enrollment_open = true;
select admin_set_pin((select id from players limit 1), '111100');
\echo == approved A approves B; then B works; A revokes B -> B blocked
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', false) is not null;
update admin_devices set approved = true where label = 'Stranger' returning label, approved;
select set_config('request.headers', '{"x-admin-device":"devB-0123456789abcdef0123456789abcdef"}', false) is not null;
select is_admin() as b_after_approve;
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', false) is not null;
update admin_devices set revoked = true where label = 'Stranger';
select set_config('request.headers', '{"x-admin-device":"devB-0123456789abcdef0123456789abcdef"}', false) is not null;
select is_admin() as b_after_revoke;
select admin_register_device('devB-0123456789abcdef0123456789abcdef', 'Stranger') ->> 'revoked' as b_sees_revoked;
reset role; reset request.jwt.claim.sub;
\echo == non-admin user registering -> admin false; anon cannot call
insert into auth.users values ('77777777-7777-7777-7777-777777777777','rando@x.com');
set role authenticated; set request.jwt.claim.sub='77777777-7777-7777-7777-777777777777';
select admin_register_device('devC-0123456789abcdef0123456789abcdef', 'x') ->> 'admin' as rando_admin;
reset role; reset request.jwt.claim.sub;
set role anon; select admin_register_device('devD-0123456789abcdef0123456789abcdef', 'x'); reset role;
select count(*) total_devices, string_agg(label || ':' || approved || '/' || revoked, ', ' order by created_at) from admin_devices;
\echo == freeze bypass now needs device too: frozen + admin user w/o device cannot submit as admin path (guard)
update app_settings set frozen = true;
set role authenticated; set request.jwt.claim.sub='99999999-9999-9999-9999-999999999999';
select set_config('request.headers', '{}', false) is not null;
select is_admin() as admin_without_device_while_frozen;
reset role; reset request.jwt.claim.sub; update app_settings set frozen = false;
