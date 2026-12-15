\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
-- 015: comments + reactions (C1-C5). One transaction, rolled back.
begin;
update app_settings set frozen = false, open_at = null, close_at = null;
set local role anon;
select player_enter('Comment A', '135700', true)->>'token' as ta \gset
select player_enter('Comment B', '246800', true)->>'token' as tb \gset
select submit_visit(:'ta', gen_random_uuid(), '{"restaurant_name":"Kirin"}', '[{"name":"Pork","count":4,"final_rating":4}]') as v1 \gset
select cardinality(numbers) as board from bingo_lock_board(:'ta', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
select bingo_mark(:'ta', 0, null, 'done') as c1 \gset

\echo == C2 B comments on As visit and bingo square; A on own visit -> t t t
select comment_add(:'tb', :'v1', null, '  Looks great!  ') is not null as on_visit,
       comment_add(:'tb', null, :'c1', 'nice square') is not null as on_square,
       comment_add(:'ta', :'v1', null, 'thanks') is not null as own;
select body from post_comments where visit_id = :'v1' order by created_at, body;
\echo == C1 C2 refusals -> 6 errors: no target, both targets, missing visit, empty, 301 chars, bad token
select comment_add(:'tb', null, null, 'x');
select comment_add(:'tb', :'v1', :'c1', 'x');
select comment_add(:'tb', gen_random_uuid(), null, 'x');
select comment_add(:'tb', :'v1', null, '   ');
select comment_add(:'tb', :'v1', null, repeat('y', 301));
select comment_add(gen_random_uuid(), :'v1', null, 'x');
\echo == C2 family-friendly -> 1 error
reset role;
insert into banned_words (word) values ('zzbadword') on conflict do nothing;
set local role anon;
select comment_add(:'tb', :'v1', null, 'you zzbadword');
\echo == C1 retracted square can not take comments -> 1 error
select bingo_unmark(:'ta', 0);
select comment_add(:'tb', null, :'c1', 'too late');
select bingo_mark(:'ta', 0, null, 'again') is not null as remarked;

\echo == C3 A can not delete Bs comment -> 1 error; B deletes own -> anon sees 1 on visit, both rows kept
select id as cb from post_comments where body = 'Looks great!' \gset
select comment_delete(:'ta', :'cb');
select comment_delete(:'tb', :'cb');
select count(*) as visible_on_visit from post_comments where visit_id = :'v1';
reset role;
select count(*) as rows_on_visit, bool_or(deleted) as one_deleted from post_comments where visit_id = :'v1';
\echo == C3 deleting again -> 1 error
set local role anon;
select comment_delete(:'tb', :'cb');
\echo == C3 anon can not update comments directly -> 1 error (permission denied)
update post_comments set body = 'hacked' where body = 'thanks';
reset role;

\echo == C3 admin denies As thanks -> admin still sees it (1); anon then sees 0
set local role authenticated; set local request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select set_config('request.headers', '{"x-admin-device":"devA-0123456789abcdef0123456789abcdef"}', true) is not null;
update post_comments set excluded = true where body = 'thanks' returning body, excluded;
select count(*) as admin_sees_on_visit from post_comments where visit_id = :'v1';
\echo == admin can not edit body -> 1 error
update post_comments set body = 'edited by admin' where body = 'thanks';
reset role;
-- drop the admin identity for the rest (set local survives reset role)
select set_config('request.headers', '{}', true) is not null as headers_cleared, set_config('request.jwt.claim.sub', '', true) is not null as claim_cleared;
set local role anon;
select count(*) as anon_sees_on_visit from post_comments where visit_id = :'v1';

\echo == C4 reactions: B hearts the visit -> t; again -> f (off); again -> t; A fire on square -> t; bad key -> 1 error
select react_toggle(:'tb', :'v1', null, 'heart') as on1;
select react_toggle(:'tb', :'v1', null, 'heart') as on2;
select react_toggle(:'tb', :'v1', null, 'heart') as on3;
select react_toggle(:'ta', null, :'c1', 'fire') as fire;
select react_toggle(:'ta', null, :'c1', 'poop');
select emoji, count(*) from post_reactions group by emoji order by emoji;
reset role;
select count(*) as reaction_rows from post_reactions;
\echo == C4 inactive rows hidden from anon: B turns heart off -> anon sees 1 (fire)
set local role anon;
select react_toggle(:'tb', :'v1', null, 'heart') as off;
select count(*) as visible_reactions from post_reactions;

\echo == C5 frozen -> 3 errors (comment, delete, react)
reset role;
update app_settings set frozen = true;
set local role anon;
select comment_add(:'tb', :'v1', null, 'frozen');
select comment_delete(:'tb', (select id from post_comments where body = 'nice square'));
select react_toggle(:'tb', :'v1', null, 'yum');
reset role;
rollback;
