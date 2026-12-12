\set ON_ERROR_STOP 0
-- 007: thumbnail names allowed by the storage policy (I7), never by game rows (T1).
\set pid 'aaaaaaaa-0000-4000-8000-000000000001'
\set fid 'bbbbbbbb-0000-4000-8000-000000000002'
set role anon;
\echo == U1 full + thumb uploads allowed -> 2 rows inserted, no errors
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'fid' || '.jpg');
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'fid' || '_t.jpg');
\echo == U2 bad names -> 4 policy errors (_x, _t_t, .png, no folder)
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'fid' || '_x.jpg');
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'fid' || '_t_t.jpg');
insert into storage.objects(bucket_id, name) values ('photos', :'pid' || '/' || :'fid' || '_t.png');
insert into storage.objects(bucket_id, name) values ('photos', :'fid' || '_t.jpg');
\echo == U3 other bucket -> policy error
insert into storage.objects(bucket_id, name) values ('other', :'pid' || '/' || :'fid' || '_t.jpg');
\echo == U4 still insert-only: update/delete -> permission errors
update storage.objects set name = name where bucket_id = 'photos';
delete from storage.objects where bucket_id = 'photos';
reset role;
select count(*) as photo_objects_for_pid from storage.objects where name like :'pid' || '/%';
\echo == T1 a thumbnail path is never a valid photo_path on any row -> 3 check-constraint errors
begin;
update restaurant_visits set photo_path = :'pid' || '/' || :'fid' || '_t.jpg' where id = (select id from restaurant_visits limit 1);
rollback;
begin;
update dumpling_entries set photo_path = :'pid' || '/' || :'fid' || '_t.jpg' where id = (select id from dumpling_entries limit 1);
rollback;
begin;
insert into bingo_completions(board_id, player_id, position, photo_path)
  select id, player_id, 15, :'pid' || '/' || :'fid' || '_t.jpg' from bingo_boards limit 1;
rollback;
\echo == T1b full path still accepted by the constraint -> t
begin;
update dumpling_entries set photo_path = :'pid' || '/' || :'fid' || '.jpg' where id = (select id from dumpling_entries limit 1) returning photo_path is not null as full_ok;
rollback;
