\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
-- 011 + 013: bingo squares take optional photo / posted dumpling / pin / note (A1-A4, D2, D3).
-- One transaction, rolled back.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
update bingo_challenges set requires_dumpling = true where number in (17, 18);   -- legacy flag: must be ignored now
set local role anon;
select player_enter('Pick Tester', '135700', true)->>'token' as tok \gset
select player_enter('Pick Other', '246800', true)->>'token' as tok2 \gset
select cardinality(numbers) as board from bingo_lock_board(:'tok', array[17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]);
select cardinality(numbers) as board2 from bingo_lock_board(:'tok2', array[17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]);

\echo == D2 posting with bingo_position never completes a square -> 0 completions
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Kirin"}',
  '[{"name":"Pork","count":4,"final_rating":4,"bingo_position":0},{"name":"Shrimp","count":2,"final_rating":3}]') as v1 \gset
select count(*) as completions from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Pick Tester';
reset role;
select id as e1 from dumpling_entries where visit_id = :'v1' and name = 'Pork' \gset
select id as e2 from dumpling_entries where visit_id = :'v1' and name = 'Shrimp' \gset
set local role anon;
select submit_visit(:'tok2', gen_random_uuid(), '{"restaurant_name":"Elsewhere"}', '[{"name":"Veg","count":1,"final_rating":3}]') as v_other \gset
reset role;
select id as e_other from dumpling_entries where visit_id = :'v_other' \gset
set local role anon;

\echo == A1 mark the legacy needs-dumpling square with nothing attached; square 1 with Pork + note; square 2 with Pork (reuse) -> t t t
select bingo_mark(:'tok', 0, null, null) is not null as plain_on_legacy_square,
       bingo_mark(:'tok', 1, null, 'with pork', null, null, null, false, :'e1') is not null as with_dumpling,
       bingo_mark(:'tok', 2, null, null, null, null, null, false, :'e1') is not null as reuse;
\echo == A1 refusals -> 2 errors: another players dumpling, bad position
select bingo_mark(:'tok', 3, null, null, null, null, null, false, :'e_other');
select bingo_mark(:'tok', 16, null, null);
\echo == legacy bingo_mark_dumpling still works, on any square -> t
select bingo_mark_dumpling(:'tok', 4, :'e2') is not null as legacy_ok;
reset role;
\echo == counted squares -> 0,1,2,4
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';

\echo == A2 deny square 1 -> Pork untouched (f, still counted), eaten still 6, counted squares -> 0,2,4
update bingo_completions c set excluded = true from bingo_boards b, players p
 where b.id = c.board_id and p.id = b.player_id and p.nickname = 'Pick Tester' and c.position = 1;
select excluded as pork_excluded, exists (select 1 from counted_entries where id = :'e1') as pork_counts from dumpling_entries where id = :'e1';
select total_dumplings as eaten_still from leaderboard l join players p on p.id = l.player_id where p.nickname = 'Pick Tester';
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';
\echo == A2 deny the Pork dumpling -> square 2 (with Pork) STILL counts -> 0,2,4
update dumpling_entries set excluded = true where id = :'e1';
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';
\echo == attaching the denied Pork to a new square is refused -> 1 error
set local role anon;
select bingo_mark(:'tok', 5, null, null, null, null, null, false, :'e1');

\echo == A3 edit square 2: keep its (now denied) Pork and change the note -> ok; swap to Shrimp -> ok; to another players -> error
select bingo_edit_square(:'tok', 2, null, 'kept pork', false, :'e1') is not null as keep_ok;
select bingo_edit_square(:'tok', 2, null, 'now shrimp', false, :'e2') is not null as swap_ok;
select bingo_edit_square(:'tok', 2, null, 'steal', false, :'e_other');
reset role;
select c.note, c.dumpling_entry_id = :'e2' as linked_shrimp from bingo_completions c join players p on p.id = c.player_id
where p.nickname = 'Pick Tester' and c.position = 2;
\echo == A3 clear the dumpling (null) -> unlinked, completed_at unchanged
select c.completed_at as t_before from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Pick Tester' and c.position = 4 \gset
set local role anon;
select bingo_edit_square(:'tok', 4, null, 'no dumpling') is not null as cleared;
reset role;
select c.dumpling_entry_id is null as unlinked, c.completed_at = :'t_before' as same_time from bingo_completions c join players p on p.id = c.player_id
where p.nickname = 'Pick Tester' and c.position = 4;

\echo == D3 edit the post: Shrimp row says replaces_entry_id -> square 2 follows the new row, same completed_at
select c.completed_at as t2 from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Pick Tester' and c.position = 2 \gset
set local role anon;
select edit_visit(:'tok', :'v1', '{"restaurant_name":"Kirin"}',
  json_build_array(json_build_object('name','Shrimp','count',3,'final_rating',4,'replaces_entry_id', :'e2'))::jsonb) is not null as edited;
reset role;
select e.name, e.count, not e.replaced as current, c.completed_at = :'t2' as same_time
from bingo_completions c join dumpling_entries e on e.id = c.dumpling_entry_id join players p on p.id = c.player_id
where p.nickname = 'Pick Tester' and c.position = 2;
\echo == D3 cannot steal links: a post naming another players entry -> their square unchanged
set local role anon;
select bingo_mark(:'tok2', 0, null, null, null, null, null, false, :'e_other') is not null as other_marked;
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Thief"}',
  json_build_array(json_build_object('name','X','count',1,'final_rating',3,'replaces_entry_id', :'e_other'))::jsonb) is not null as thief_post;
reset role;
select c.dumpling_entry_id = :'e_other' as still_linked from bingo_completions c join players p on p.id = c.player_id
where p.nickname = 'Pick Other' and c.position = 0;

\echo == A4 paste challenges: anon -> error; admin without device -> error
set local role anon;
select admin_replace_challenges(array_fill('x'::text, array[20]));
reset role;
set local role authenticated; set local request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select set_config('request.headers', '{}', true) is not null;
select admin_replace_challenges(array_fill('x'::text, array[20]));
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', true) is not null;
select is_admin() as admin_with_device;
\echo == A4 validation -> 2 errors: only 15 lines, a 301-character line
select admin_replace_challenges(array_fill('x'::text, array[15]));
select admin_replace_challenges(array_fill('x'::text, array[19]) || repeat('y', 301));
\echo == A4 paste 20 -> {updated 20, added 0, deactivated 44}; 20 active; #1 text trimmed
select admin_replace_challenges(array(select '  Challenge ' || g || '  ' from generate_series(1, 20) g)) as result;
select count(*) filter (where active) as active, (select text from bingo_challenges where number = 1) as first from bingo_challenges;
\echo == A4 paste 70 -> {updated 64, added 6, deactivated 0}; 70 active; boards untouched (still 16 numbers)
select admin_replace_challenges(array(select 'New ' || g from generate_series(1, 70) g)) as result;
select count(*) filter (where active) as active, max(number) as max_number from bingo_challenges;
select cardinality(numbers) as board_numbers from bingo_boards b join players p on p.id = b.player_id where p.nickname = 'Pick Tester';
reset role;
rollback;
