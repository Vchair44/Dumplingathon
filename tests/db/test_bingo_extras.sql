\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
-- 014: bonus challenges after a blackout (X1-X5). One transaction, rolled back.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
update bingo_challenges set active = true where number <= 64;
set local role anon;
select player_enter('Extra Tester', '135700', true)->>'token' as tok \gset
select player_enter('Extra Other', '246800', true)->>'token' as tok2 \gset
select cardinality(numbers) as board from bingo_lock_board(:'tok', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Kirin"}', '[{"name":"Pork","count":4,"final_rating":4}]') as v1 \gset
reset role;
select id as e1 from dumpling_entries where visit_id = :'v1' \gset
set local role anon;

\echo == X4 before blackout: mark extra 40 -> 1 error (unlock with a blackout)
select bingo_extra_mark(:'tok', 40, null, 'too early');
\echo == mark all 16 squares -> blackout set, completed 16, extras 0
select count(bingo_mark(:'tok', g, null, null)) as marked from generate_series(0, 15) g;
reset role;
select completed, bingos, blackout_at is not null as blackout, extras, extras_last_at is null as no_extra_time
from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
select blackout_at as t_blackout, last_at as t_last from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester' \gset
set local role anon;

\echo == X4 refusals -> 3 errors: on my board (#5), inactive/missing (#999), other player (no board yet)
select bingo_extra_mark(:'tok', 5, null, null);
select bingo_extra_mark(:'tok', 999, null, null);
select bingo_extra_mark(:'tok2', 40, null, null);
\echo == X1 mark extras 40 (with Pork + note + pin) and 41 -> t t; marking 40 again -> 1 error
select bingo_extra_mark(:'tok', 40, null, 'bonus', 37.1, -122.1, 'Kirin', false, :'e1') is not null as x40,
       bingo_extra_mark(:'tok', 41, null, null) is not null as x41;
select bingo_extra_mark(:'tok', 40, null, null);
reset role;
\echo == X2 squares unchanged: completed 16, blackout and last_at same; X3 extras 2
select completed, bingos, blackout_at = :'t_blackout' as same_blackout, last_at = :'t_last' as same_last, extras, extras_last_at is not null as extra_time
from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
select count(*) as counted_rows from bingo_counted k join bingo_boards b on b.id = k.board_id join players p on p.id = b.player_id where p.nickname = 'Extra Tester';
\echo == X1 constraint: a row with both position and challenge_number -> 1 error
insert into bingo_completions (board_id, player_id, position, challenge_number)
select b.id, b.player_id, 0, 50 from bingo_boards b join players p on p.id = b.player_id where p.nickname = 'Extra Tester';

\echo == X4 edit extra 40 note, keep dumpling; completed_at unchanged -> t, edited, t
select completed_at as t40 from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Extra Tester' and challenge_number = 40 \gset
set local role anon;
select bingo_extra_edit(:'tok', 40, null, 'edited', false, :'e1') is not null as edited;
reset role;
select note, completed_at = :'t40' as same_time from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Extra Tester' and challenge_number = 40;

\echo == admin denies extra 41 -> extras 1; denies square 0 -> blackout gone, extras still 1 (kept)
update bingo_completions c set excluded = true from players p where p.id = c.player_id and p.nickname = 'Extra Tester' and c.challenge_number = 41;
select extras from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
update bingo_completions c set excluded = true from players p where p.id = c.player_id and p.nickname = 'Extra Tester' and c.position = 0;
select completed, blackout_at is null as no_blackout, extras from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
\echo == X4 without blackout -> 3 errors: new extra 42, re-mark denied 41, edit 40; unmark 40 still works -> extras 0
set local role anon;
select bingo_extra_mark(:'tok', 42, null, null);
select bingo_extra_mark(:'tok', 41, null, null);
select bingo_extra_edit(:'tok', 40, null, 'x');
select bingo_extra_unmark(:'tok', 40);
reset role;
select extras from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
\echo == restore square 0 -> blackout back; re-mark denied 41 and retracted 40 -> reuse rows, extras 2, 2 extra rows total
update bingo_completions c set excluded = false from players p where p.id = c.player_id and p.nickname = 'Extra Tester' and c.position = 0;
set local role anon;
select bingo_extra_mark(:'tok', 41, null, 'again') is not null as x41, bingo_extra_mark(:'tok', 40, null, null) is not null as x40;
reset role;
select extras, (select count(*) from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Extra Tester' and c.challenge_number is not null) as rows
from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';

\echo == X5 freeze blocks extras -> 1 error; family-friendly note check -> 1 error
update app_settings set frozen = true;
set local role anon;
select bingo_extra_mark(:'tok', 43, null, null);
reset role;
update app_settings set frozen = false;
insert into banned_words (word) values ('zzbadword') on conflict do nothing;
set local role anon;
select bingo_extra_mark(:'tok', 43, null, 'zzbadword');
\echo == old bingo_mark and bingo_edit_square never touch extras: edit square 3 note -> ok, extras rows 2
select bingo_edit_square(:'tok', 3, null, 'sq3') is not null as sq_edit;
reset role;
select count(*) as extra_rows from bingo_completions c join players p on p.id = c.player_id where p.nickname = 'Extra Tester' and c.challenge_number is not null;
\echo == board denied -> extras 0, no blackout
update bingo_boards b set excluded = true from players p where p.id = b.player_id and p.nickname = 'Extra Tester';
select extras, blackout_at is null as no_blackout from bingo_standings s join players p on p.id = s.player_id where p.nickname = 'Extra Tester';
rollback;
