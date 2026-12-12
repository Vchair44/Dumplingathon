\set ON_ERROR_STOP 0
-- 010: scoring (S1-S4). All inside one transaction, rolled back at the end.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
\set p 'cccccccc-0000-4000-8000-00000000000a'
\set q 'cccccccc-0000-4000-8000-00000000000b'
insert into players(id, nickname) values (:'p', 'Score Tester'), (:'q', 'Score Other');
-- P: Kirin visit 1 (2 dumplings), Kirin visit 2 (5; name spelled with odd case/spaces), Din Tai Fung (10 over 2 kinds),
--    Lone Pine (1). Q: Kirin (4).
insert into restaurant_visits(id, client_submission_id, player_id, nickname, restaurant_name, created_at) values
  ('dddddddd-0000-4000-8000-000000000001', gen_random_uuid(), :'p', 'Score Tester', 'Kirin',            now() - interval '5 h'),
  ('dddddddd-0000-4000-8000-000000000002', gen_random_uuid(), :'p', 'Score Tester', '  KIRIN  ',        now() - interval '4 h'),
  ('dddddddd-0000-4000-8000-000000000003', gen_random_uuid(), :'p', 'Score Tester', 'Din  Tai Fung',    now() - interval '3 h'),
  ('dddddddd-0000-4000-8000-000000000004', gen_random_uuid(), :'p', 'Score Tester', 'Lone Pine',        now() - interval '2 h'),
  ('dddddddd-0000-4000-8000-000000000005', gen_random_uuid(), :'q', 'Score Other',  'kirin',            now() - interval '1 h');
insert into dumpling_entries(id, visit_id, player_id, name, count, final_rating) values
  ('eeeeeeee-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', :'p', 'Pork', 2, 4),
  ('eeeeeeee-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', :'p', 'Pork', 5, 4),
  ('eeeeeeee-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000003', :'p', 'XLB',  6, 5),
  ('eeeeeeee-0000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-000000000003', :'p', 'Shrimp', 4, 3),
  ('eeeeeeee-0000-4000-8000-000000000005', 'dddddddd-0000-4000-8000-000000000004', :'p', 'Veg',  1, 3),
  ('eeeeeeee-0000-4000-8000-000000000006', 'dddddddd-0000-4000-8000-000000000005', :'q', 'Pork', 4, 4);

\echo == S1/S2 per visit (expect kirin 2/2, kirin 5/1, din tai fung 10/3, lone pine 1/1, Q kirin 4/3)
select restaurant_key, eaten, scored from visit_scores where player_id in (:'p', :'q') order by player_id, visit_id;
\echo == S4 leaderboard: P eaten 18 score 7 | Q eaten 4 score 3
select nickname, total_dumplings, score from leaderboard where player_id in (:'p', :'q') order by nickname desc;

\echo == S3 deny Kirin visit 1 -> visit 2 moves up to 3/3; P score still 7 (3+3+1)
update restaurant_visits set excluded = true where id = 'dddddddd-0000-4000-8000-000000000001';
select restaurant_key, eaten, scored from visit_scores where player_id = :'p' and restaurant_key = 'kirin';
select score from leaderboard where player_id = :'p';
\echo == S3 deny XLB entry -> Din Tai Fung 4/3 (still capped); deny Shrimp too -> no row, score 4
update dumpling_entries set excluded = true where id = 'eeeeeeee-0000-4000-8000-000000000003';
select eaten, scored from visit_scores where visit_id = 'dddddddd-0000-4000-8000-000000000003';
update dumpling_entries set excluded = true where id = 'eeeeeeee-0000-4000-8000-000000000004';
select count(*) as dtf_rows from visit_scores where visit_id = 'dddddddd-0000-4000-8000-000000000003';
select score from leaderboard where player_id = :'p';
\echo == S3 approve everything back -> exactly the original numbers (2/2, 5/1, 10/3, 1/1; score 7)
update restaurant_visits set excluded = false where id = 'dddddddd-0000-4000-8000-000000000001';
update dumpling_entries set excluded = false where id in ('eeeeeeee-0000-4000-8000-000000000003', 'eeeeeeee-0000-4000-8000-000000000004');
select eaten || '/' || scored as eaten_scored from visit_scores where player_id = :'p' order by visit_id;
select score from leaderboard where player_id = :'p';
\echo == S2 sum of scored per player/restaurant never exceeds 3, over all data -> 0 violations
select count(*) as over_cap from (select player_id, restaurant_key, sum(scored) s from visit_scores group by 1, 2 having sum(scored) > 3) x;
\echo == S4 for every player score = sum(visit_scores) and score <= total_dumplings -> 0 mismatches
select count(*) as mismatches from leaderboard l
where l.score <> coalesce((select sum(scored) from visit_scores s where s.player_id = l.player_id), 0) or l.score > l.total_dumplings;
\echo == anon can read visit_scores and leaderboard.score -> t t
set local role anon;
select (select count(*) from visit_scores where player_id = :'p') = 4 as anon_scores, (select score from leaderboard where player_id = :'p') = 7 as anon_lb;
reset role;
rollback;
