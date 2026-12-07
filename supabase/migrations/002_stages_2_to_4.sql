-- =====================================================================
-- Dumplingathon: Stages 2-4 migration (photos, leaderboard, live feed, admin)
-- Run AFTER schema.sql. Paste into Supabase → SQL Editor → Run.
--
-- NON-DESTRUCTIVE: keeps all existing data. Safe to re-run.
--
-- New invariants:
--   I6. Photos are optional (restaurant and dumpling). When a photo_path IS
--       given, submit_visit() rejects the submission unless the photo already
--       exists in the `photos` bucket under the submitting player's folder
--       (photos/<player_id>/<uuid>.jpg). No photo means photo_path = NULL;
--       the UI shows a dumpling-emoji placeholder.
--   I7. Players can upload photos but never overwrite or delete one.
--   I8. Leaderboards count only rows where neither the entry nor its visit
--       is excluded. They're views over the live tables, so toggling
--       `excluded` takes effect immediately in both directions.
--   I9. Inserts and updates on visits/entries are broadcast over Realtime.
--       The client refetches on each event instead of patching its state,
--       so a missed event costs freshness, never correctness.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Photo storage
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 2097152, array['image/jpeg'])   -- 2 MB cap; client shrinks to ~300 KB
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos: upload" on storage.objects;
drop policy if exists "photos: read"   on storage.objects;

-- I7: insert only (no update/delete policy exists), and only at <uuid>/<uuid>.jpg.
create policy "photos: upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'photos'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  );
-- The bucket is public anyway (everyone sees the feed); this lets the upload call read back its own row.
create policy "photos: read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'photos');

-- ---------------------------------------------------------------------
-- Photo columns
-- ---------------------------------------------------------------------
alter table public.restaurant_visits add column if not exists photo_path text;
alter table public.dumpling_entries  add column if not exists photo_path text;

alter table public.restaurant_visits drop constraint if exists visit_photo_path_format;
alter table public.restaurant_visits add  constraint visit_photo_path_format
  check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$');
alter table public.dumpling_entries drop constraint if exists entry_photo_path_format;
alter table public.dumpling_entries add  constraint entry_photo_path_format
  check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$');

-- Internal helper (not callable by clients): I6 checks.
create or replace function public._assert_photo(p_path text, p_player_id uuid, p_what text)
returns void language plpgsql stable security definer set search_path = public, storage as $$
begin
  if p_path is null then return; end if;
  if split_part(p_path, '/', 1) <> p_player_id::text then
    raise exception '% photo belongs to a different player', p_what;
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'photos' and name = p_path) then
    raise exception '% photo was not uploaded (missing %)', p_what, p_path;
  end if;
end;
$$;
revoke all on function public._assert_photo(text, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- submit_visit v2: same signature (grants are preserved), now with optional photos
-- ---------------------------------------------------------------------
create or replace function public.submit_visit(
  p_player_id             uuid,
  p_nickname              text,
  p_client_submission_id  uuid,
  p_visit                 jsonb,
  p_dumplings             jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid;
  v_n      int;
  v_i      int := 0;
  v_photo  text;
  d        jsonb;
begin
  -- I4: retry of a committed submission returns the original id.
  select id into v_id from restaurant_visits where client_submission_id = p_client_submission_id;
  if v_id is not null then
    return v_id;
  end if;

  if p_player_id is null or p_client_submission_id is null then
    raise exception 'player_id and client_submission_id are required';
  end if;
  if p_visit is null or jsonb_typeof(p_visit) <> 'object' then
    raise exception 'visit must be a JSON object';
  end if;
  if p_dumplings is null or jsonb_typeof(p_dumplings) <> 'array' then
    raise exception 'dumplings must be a JSON array';
  end if;
  v_n := jsonb_array_length(p_dumplings);
  if v_n < 1 or v_n > 30 then
    raise exception 'need 1..30 dumpling entries, got %', v_n;
  end if;

  insert into players (id, nickname) values (p_player_id, btrim(p_nickname))
  on conflict (id) do update set nickname = btrim(p_nickname), updated_at = now();

  v_photo := nullif(btrim(p_visit->>'photo_path'), '');
  perform _assert_photo(v_photo, p_player_id, 'Restaurant');

  insert into restaurant_visits
    (client_submission_id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, photo_path, extras)
  values (
    p_client_submission_id,
    p_player_id,
    btrim(p_nickname),
    btrim(p_visit->>'restaurant_name'),
    nullif(btrim(p_visit->>'location_text'), ''),
    (p_visit->>'lat')::double precision,
    (p_visit->>'lng')::double precision,
    nullif(btrim(p_visit->>'notes'), ''),
    v_photo,
    coalesce(p_visit->'extras', '{}'::jsonb)
  )
  returning id into v_id;

  for d in select value from jsonb_array_elements(p_dumplings) loop
    v_i := v_i + 1;
    v_photo := nullif(btrim(d->>'photo_path'), '');               -- optional (I6)
    perform _assert_photo(v_photo, p_player_id, format('Dumpling #%s', v_i));

    insert into dumpling_entries (visit_id, player_id, name, count, final_rating, notes, photo_path, extras)
    values (
      v_id,
      p_player_id,
      btrim(d->>'name'),
      (d->>'count')::int,
      (d->>'final_rating')::smallint,
      nullif(btrim(d->>'notes'), ''),
      v_photo,
      coalesce(d->'extras', '{}'::jsonb)
    );
  end loop;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Leaderboard views (I8)
-- security_invoker: views run with the caller's permissions, so table RLS still applies.
-- ---------------------------------------------------------------------
drop view if exists public.leaderboard;
drop view if exists public.counted_entries;

create view public.counted_entries with (security_invoker = true) as
select e.id, e.visit_id, e.player_id, e.name, e.name_key, e.count, e.final_rating, e.created_at
from public.dumpling_entries e
join public.restaurant_visits v on v.id = e.visit_id
where not e.excluded and not v.excluded;

create view public.leaderboard with (security_invoker = true) as
select
  p.id                                 as player_id,
  p.nickname,
  coalesce(sum(c.count), 0)::int       as total_dumplings,
  count(distinct c.name_key)::int      as unique_dumplings,
  count(distinct c.visit_id)::int      as visits,
  max(c.created_at)                    as last_counted_at
from public.players p
left join public.counted_entries c on c.player_id = p.id
group by p.id, p.nickname;

grant select on public.counted_entries, public.leaderboard to anon, authenticated;

-- ---------------------------------------------------------------------
-- Realtime (I9)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['restaurant_visits', 'dumpling_entries'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Admins (Stage 4): after creating the users in Authentication → Users, run:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email in ('you@example.com', 'winni@example.com')
--   on conflict do nothing;
--
-- Check:  select u.email from public.admins a join auth.users u on u.id = a.user_id;
-- ---------------------------------------------------------------------
