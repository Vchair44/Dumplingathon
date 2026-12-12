\set ON_ERROR_STOP 0
-- 008: game window. Runs after test_totals_pins_devices (Form Tester has a locked board; device A approved).
\echo == M1 legacy timers convert (re-running the migration does the conversion)
update app_settings set frozen = true,  flip_at = now() + interval '1 hour', open_at = null, close_at = null;
\i supabase/migrations/008_game_window.sql
select 'frozen+future flip -> opens at flip' as k, frozen, open_at is not null as has_open, close_at is null as no_close, flip_at is null as flip_cleared, game_is_live() as live from app_settings;
update app_settings set frozen = false, flip_at = now() + interval '1 hour';
\i supabase/migrations/008_game_window.sql
select 'live+future flip -> closes at flip' as k, frozen, open_at is null as no_open, close_at is not null as has_close, game_is_live() as live from app_settings;
update app_settings set frozen = true,  flip_at = now() - interval '1 minute', open_at = null, close_at = null;
\i supabase/migrations/008_game_window.sql
select 'frozen+passed flip -> live' as k, frozen, game_is_live() as live from app_settings;
update app_settings set frozen = false, flip_at = now() - interval '1 minute';
\i supabase/migrations/008_game_window.sql
select 'live+passed flip -> frozen' as k, frozen, game_is_live() as live from app_settings;
\echo == M1 re-run with no legacy timer changes nothing -> f|t
update app_settings set frozen = false, open_at = null, close_at = now() + interval '2 hours';
\i supabase/migrations/008_game_window.sql
select frozen, close_at is not null as close_kept from app_settings;

\echo == S2 modes -> live column: t f t f f t
update app_settings set frozen = false, open_at = null, close_at = null;                                          select 'live now' k, game_is_live() live;
update app_settings set frozen = true,  open_at = null, close_at = null;                                          select 'freeze now' k, game_is_live() live;
update app_settings set frozen = false, open_at = null, close_at = now() + interval '3 hours';                     select 'live for 3h' k, game_is_live() live;
update app_settings set frozen = false, open_at = now() - interval '2 hours', close_at = now() - interval '1 hour'; select 'window ended' k, game_is_live() live;
update app_settings set frozen = false, open_at = now() + interval '1 hour', close_at = null;                       select 'window not started' k, game_is_live() live;
update app_settings set frozen = false, open_at = now() - interval '1 hour', close_at = null;                       select 'open-ended window started' k, game_is_live() live;
\echo == S2 freeze overrides a window -> f
update app_settings set frozen = true, open_at = now() - interval '1 hour', close_at = now() + interval '1 hour';  select game_is_live() live;

\echo == S2'' end before start -> check-constraint error
update app_settings set frozen = false, open_at = now() + interval '2 hours', close_at = now() + interval '1 hour';

\echo == get_app_state exposes the window, not flip_at -> t|t|f
select (get_app_state()::jsonb) ? 'open_at', (get_app_state()::jsonb) ? 'close_at', (get_app_state()::jsonb) ? 'flip_at';

\echo == S3 enforcement follows the window: closed -> frozen error; open -> marked
update app_settings set frozen = false, open_at = now() + interval '1 hour', close_at = null;
set role anon;
select (player_enter('Form Tester','246800')->>'token') as tok \gset
select bingo_mark(:'tok', 9, null, 'too early') is not null as marked_early;
reset role;
update app_settings set open_at = now() - interval '1 minute';
set role anon;
select bingo_mark(:'tok', 9, null, 'on time') is not null as marked_on_time;
reset role;

\echo == only admins edit the window: anon -> permission error; approved admin device -> 1 row
set role anon;
update app_settings set close_at = null;
reset role;
set role authenticated; set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', false) is not null as hdr;
update app_settings set close_at = now() + interval '5 hours' returning close_at is not null as admin_set_close;
reset role; reset request.jwt.claim.sub;
update app_settings set frozen = false, open_at = null, close_at = null;
