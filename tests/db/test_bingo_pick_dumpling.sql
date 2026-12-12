\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
-- 011: dumpling squares are completed by picking a posted dumpling (D1-D4). One transaction, rolled back.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
update bingo_challenges set requires_dumpling = (number in (17, 18)) where number between 17 and 19;
set local role anon;
select player_enter('Pick Tester', '135700', true)->>'token' as tok \gset
select player_enter('Pick Other', '246800', true)->>'token' as tok2 \gset
select cardinality(numbers) as board from bingo_lock_board(:'tok', array[17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]);
select cardinality(numbers) as board2 from bingo_lock_board(:'tok2', array[17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]);

\echo == D2 posting with bingo_position no longer completes a square -> 0 completions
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

\echo == D1 pick Pork for squares 0 and 1 (reuse allowed) -> 2 ids
select bingo_mark_dumpling(:'tok', 0, :'e1') is not null as sq0, bingo_mark_dumpling(:'tok', 1, :'e1') is not null as sq1;
\echo == D1 refusals -> 4 errors: non-dumpling square, another players dumpling, bad position, bingo_mark on a dumpling square
select bingo_mark_dumpling(:'tok', 2, :'e1');
select bingo_mark_dumpling(:'tok', 0, :'e_other');
select bingo_mark_dumpling(:'tok', 16, :'e1');
select bingo_mark(:'tok', 0, null, 'trying');
reset role;
\echo == counted squares -> 0,1
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';

\echo == D4 deny square 0 -> Pork untouched (excluded f, still counted), counted squares -> 1
update bingo_completions c set excluded = true from bingo_boards b, players p
 where b.id = c.board_id and p.id = b.player_id and p.nickname = 'Pick Tester' and c.position = 0;
select excluded as pork_excluded, exists (select 1 from counted_entries where id = :'e1') as pork_counts from dumpling_entries where id = :'e1';
select total_dumplings as eaten_still from leaderboard l join players p on p.id = l.player_id where p.nickname = 'Pick Tester';
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';

\echo == denying the dumpling still stops its square counting -> counted squares: (none)
update dumpling_entries set excluded = true where id = :'e1';
select coalesce(string_agg(position::text, ','), '(none)') as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';
\echo == picking the denied dumpling is refused -> 1 error
set local role anon;
select bingo_mark_dumpling(:'tok', 1, :'e1');
reset role;

\echo == D1b the dumpling of square 1 no longer counts: re-pick with Shrimp -> fresh time, counts again
update bingo_completions c set completed_at = now() - interval '1 hour' from bingo_boards b, players p
 where b.id = c.board_id and p.id = b.player_id and p.nickname = 'Pick Tester' and c.position = 1;
set local role anon;
select bingo_mark_dumpling(:'tok', 1, :'e2') is not null as repicked;
reset role;
select c.completed_at > now() - interval '1 minute' as fresh_time, c.dumpling_entry_id = :'e2' as linked_shrimp
from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Pick Tester' and c.position = 1;

\echo == D3 edit the post: Shrimp row says replaces_entry_id -> square 1 follows it, same completed_at, still counts
select c.completed_at as t_before from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Pick Tester' and c.position = 1 \gset
set local role anon;
select edit_visit(:'tok', :'v1', '{"restaurant_name":"Kirin"}',
  json_build_array(json_build_object('name','Shrimp','count',3,'final_rating',4,'replaces_entry_id', :'e2'))::jsonb) is not null as edited;
reset role;
select e.name, e.count, not e.replaced as current, c.completed_at = :'t_before' as same_time
from bingo_completions c join dumpling_entries e on e.id = c.dumpling_entry_id join players p on p.id = c.player_id
where p.nickname = 'Pick Tester' and c.position = 1;
select string_agg(position::text, ',' order by position) as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';

\echo == D3 a row removed by an edit -> its square stops counting (edit again without replaces_entry_id) -> (none)
set local role anon;
select edit_visit(:'tok', :'v1', '{"restaurant_name":"Kirin"}', '[{"name":"Chive","count":2,"final_rating":3}]') is not null as edited2;
reset role;
select coalesce(string_agg(position::text, ','), '(none)') as counted from bingo_counted bc join bingo_boards b on b.id = bc.board_id
  join players p on p.id = b.player_id where p.nickname = 'Pick Tester';

\echo == D3 cannot steal links: a new post naming an entry of another player -> other players square unchanged
set local role anon;
select bingo_mark_dumpling(:'tok2', 0, :'e_other') is not null as other_marked;
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Thief"}',
  json_build_array(json_build_object('name','X','count',1,'final_rating',3,'replaces_entry_id', :'e_other'))::jsonb) is not null as thief_post;
reset role;
select c.dumpling_entry_id = :'e_other' as still_linked from bingo_completions c join players p on p.id = c.player_id
where p.nickname = 'Pick Other' and c.position = 0;
\echo == garbage replaces_entry_id is ignored, post still saves -> t
set local role anon;
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Odd"}', '[{"name":"Y","count":1,"final_rating":3,"replaces_entry_id":"nope"}]') is not null as odd_ok;
reset role;
rollback;
