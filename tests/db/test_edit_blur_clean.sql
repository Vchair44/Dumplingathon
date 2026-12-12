\set ON_ERROR_STOP 0
-- 009: edit own posts, photo blur, family-friendly text. Runs last (game live, window cleared).
update app_settings set frozen = false, open_at = null, close_at = null;

\echo == C2 matcher: word vs prefix, leetspeak, spacing, repeats (hit column)
select k, _profanity_hit(k) as hit from (values
  ('Classic pork & chive'), ('assorted dumplings'), ('Scunthorpe dumpling house'), ('shiitake cocktail cumin'),
  ('spicy wontons'), ('this is shit'), ('F U C K'), ('f.u.c.k this'), ('fuuuuck'), ('sh1t'), ('$hit'),
  ('what the fucking heck'), ('a s s'), ('3 pork 4 beef'), ('f*ck'), ('sh**t'), ('5 * 3 = 15'), ('****'), ('b!tch'), ('bullshit'), ('')
) t(k);

\echo == C1 nickname: new dirty name -> family-friendly error; clean -> ok
set role anon;
select player_enter('Shit Lord', '111100', true)->>'error' as dirty_create;
select (player_enter('Clean Tester', '135700', true)->>'ok') as clean_create;
select (player_enter('Clean Tester', '135700')->>'token') as tok \gset
select player_rename(:'tok', 'B1tch') as dirty_rename;
reset role;

\echo == C1 existing dirty rows stay editable by hosts (deny/undeny an old row) -> 1 row
alter table restaurant_visits disable trigger clean_text;
insert into restaurant_visits (client_submission_id, player_id, nickname, restaurant_name)
  select gen_random_uuid(), id, nickname, 'Old shit place' from players where nickname = 'Clean Tester';
alter table restaurant_visits enable trigger clean_text;
update restaurant_visits set excluded = true where restaurant_name = 'Old shit place' returning excluded;

\echo == C1 submit_visit with a dirty field -> error naming the field (4 errors), no rows added
set role anon;
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Fucking Good Dumplings"}', '[{"name":"pork","count":3,"final_rating":4}]');
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Din Tai Fung","notes":"damn tasty"}', '[{"name":"pork","count":3,"final_rating":4}]');
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Din Tai Fung"}', '[{"name":"ass dumpling","count":3,"final_rating":4}]');
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Din Tai Fung"}', '[{"name":"pork","count":3,"final_rating":4,"extras":{"flavor":5,"comment":"tastes like sh1t"}}]');
reset role;
select count(*) as dirty_rows_added from restaurant_visits where restaurant_name in ('Fucking Good Dumplings', 'Din Tai Fung');

\echo == B1 submit with blurred photos -> visit blur t, entry blur t/f; blur without photo stored f
select id as pid from players where nickname = 'Clean Tester' \gset
select gen_random_uuid() as f1, gen_random_uuid() as f2 \gset
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'f1' || '.jpg'), ('photos', :'pid' || '/' || :'f2' || '.jpg');
set role anon;
select submit_visit(:'tok', gen_random_uuid(),
  jsonb_build_object('restaurant_name', 'Clean Place', 'photo_path', :'pid' || '/' || :'f1' || '.jpg', 'photo_blur', true),
  jsonb_build_array(
    jsonb_build_object('name', 'pork', 'count', 2, 'final_rating', 5, 'photo_path', :'pid' || '/' || :'f2' || '.jpg', 'photo_blur', true),
    jsonb_build_object('name', 'veg', 'count', 3, 'final_rating', 4, 'photo_blur', true))) as vid \gset
reset role;
select photo_blur as visit_blur from restaurant_visits where id = :'vid';
select name, photo_blur from dumpling_entries where visit_id = :'vid' order by name;

\echo == E1 edit a NOT denied own visit -> ok; old entries replaced (2), new counted (1), edited_at set, blur off
set role anon;
select edit_visit(:'tok', :'vid',
  jsonb_build_object('restaurant_name', 'Clean Place', 'photo_path', :'pid' || '/' || :'f1' || '.jpg', 'photo_blur', false),
  '[{"name":"pork","count":7,"final_rating":5}]') = :'vid' as edited;
reset role;
select photo_blur as visit_blur_after, edited_at is not null as edited_at_set, excluded from restaurant_visits where id = :'vid';
select replaced, count(*) from dumpling_entries where visit_id = :'vid' group by replaced order by replaced;

\echo == E1 edit with a dirty word -> error; visit unchanged (Clean Place, pork x7)
set role anon;
select edit_visit(:'tok', :'vid', '{"restaurant_name":"Clean Place","notes":"what the fuck"}', '[{"name":"pork","count":7,"final_rating":5}]');
reset role;
select v.restaurant_name, v.notes, e.name, e.count from restaurant_visits v join dumpling_entries e on e.visit_id = v.id and not e.replaced where v.id = :'vid';

\echo == E1 someone else cannot edit it -> not yours error
set role anon;
select (player_enter('Form Tester','246800')->>'token') as tok2 \gset
select edit_visit(:'tok2', :'vid', '{"restaurant_name":"Hijack"}', '[{"name":"pork","count":1,"final_rating":1}]');
reset role;

\echo == E1 edit keeps a linked bingo square time: completed_at unchanged -> t, relinked to the new entry -> t
set role anon;
select cardinality(numbers) from bingo_lock_board(:'tok', array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
select submit_visit(:'tok', gen_random_uuid(), '{"restaurant_name":"Bingo Place"}', '[{"name":"har gow","count":4,"final_rating":5,"bingo_position":2}]') as bvid \gset
reset role;
select completed_at as t0 from bingo_completions where player_id = :'pid' and position = 2 \gset
select pg_sleep(0.05);
set role anon;
select edit_visit(:'tok', :'bvid', '{"restaurant_name":"Bingo Place"}', '[{"name":"har gow","count":5,"final_rating":5,"bingo_position":2}]') is not null as edited;
reset role;
select c.completed_at = :'t0'::timestamptz as time_kept, e.replaced = false as linked_to_new
from bingo_completions c join dumpling_entries e on e.id = c.dumpling_entry_id where c.player_id = :'pid' and c.position = 2;

\echo == B3 bingo_mark with blur -> t; old 7-arg call style still works -> f (no photo)
select gen_random_uuid() as f3 \gset
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'f3' || '.jpg');
set role anon;
select bingo_mark(p_token => :'tok', p_position => 3, p_photo_path => :'pid' || '/' || :'f3' || '.jpg', p_note => 'proof', p_photo_blur => true) is not null as marked;
select bingo_mark(p_token => :'tok', p_position => 4, p_photo_path => null, p_note => 'no photo', p_lat => null, p_lng => null, p_location => null) is not null as marked_old_style;
reset role;
select position, photo_blur from bingo_completions where player_id = :'pid' and position in (3, 4) order by position;

\echo == C1 bingo note with a dirty word -> error
set role anon;
select bingo_mark(:'tok', 5, null, 'f*ck yeah');
select bingo_mark(:'tok', 5, null, 'piss easy');
reset role;

\echo == E2 bingo_edit_square: clear photo + new note, completed_at kept -> null|f|edited note|t
select completed_at as t3 from bingo_completions where player_id = :'pid' and position = 3 \gset
set role anon;
select bingo_edit_square(:'tok', 3, null, 'edited note', true) is not null as edited;
reset role;
select photo_path, photo_blur, note, completed_at = :'t3'::timestamptz as time_kept from bingo_completions where player_id = :'pid' and position = 3;
\echo == E2 re-add photo blurred -> t
set role anon;
select bingo_edit_square(:'tok', 3, :'pid' || '/' || :'f3' || '.jpg', 'edited note', true) is not null as edited;
reset role;
select photo_blur from bingo_completions where player_id = :'pid' and position = 3;

\echo == E2 refusals: dirty note, unmarked square, dumpling-linked square, denied square
set role anon;
select bingo_edit_square(:'tok', 3, null, 'cunt', false);
select bingo_edit_square(:'tok', 10, null, 'nope', false);
select bingo_edit_square(:'tok', 2, null, 'nope', false);
reset role;
update bingo_completions set excluded = true where player_id = :'pid' and position = 4;
set role anon;
select bingo_edit_square(:'tok', 4, null, 'nope', false);
reset role;

\echo == S3 edits are blocked while frozen -> 2 frozen errors
update app_settings set frozen = true;
set role anon;
select edit_visit(:'tok', :'vid', '{"restaurant_name":"Clean Place"}', '[{"name":"pork","count":8,"final_rating":5}]');
select bingo_edit_square(:'tok', 3, null, 'frozen edit', false);
reset role;
update app_settings set frozen = false;

\echo == banned_words is invisible to players -> permission error
set role anon;
select count(*) from banned_words;
reset role;
