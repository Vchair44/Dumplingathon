-- =====================================================================
-- Dumplingathon — Stage 1 schema
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run.
-- Safe to re-run: it drops and recreates the Stage 1 objects.
--   (Re-running DELETES ALL DATA in these tables. Fine before the party,
--    not during it.)
--
-- Invariants enforced here (not just in the UI):
--   I1. Rows are never deleted by clients. Exclusion is a flag (`excluded`).
--   I2. Clients cannot INSERT/UPDATE/DELETE tables directly. The only write
--       path for players is submit_visit(), which inserts a visit and its
--       dumpling entries in ONE transaction (no orphan visits, no orphan
--       entries).
--   I3. The only column anyone can ever UPDATE is `excluded`, and only users
--       listed in public.admins (you + Winni) can do it.
--   I4. Retrying a submission (flaky party wifi) with the same
--       client_submission_id never creates a duplicate.
--   I5. Core values are range-checked by the DB: count 1..500, final_rating
--       1..5, nickname / names non-blank with length caps.
--
-- Known non-invariant: player_id comes from the browser, so a determined
-- guest could impersonate another player. Acceptable for a birthday party;
-- the admin exclude flag is the remedy.
-- =====================================================================

drop function if exists public.submit_visit(uuid, text, uuid, jsonb, jsonb);
drop table if exists public.dumpling_entries;
drop table if exists public.restaurant_visits;
drop table if exists public.players;
drop table if exists public.admins;
drop function if exists public.is_admin();  -- after tables: policies depend on it

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table public.players (
  id          uuid primary key,                 -- generated in the browser, kept in localStorage
  nickname    text not null check (char_length(btrim(nickname)) between 1 and 40),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.restaurant_visits (
  id                    uuid primary key default gen_random_uuid(),
  client_submission_id  uuid not null unique,    -- I4: idempotency key
  player_id             uuid not null references public.players(id),
  nickname              text not null,           -- snapshot at submit time (players.nickname is the current one)
  restaurant_name       text not null check (char_length(btrim(restaurant_name)) between 1 and 120),
  location_text         text check (location_text is null or char_length(location_text) <= 200),
  lat                   double precision check (lat between -90 and 90),
  lng                   double precision check (lng between -180 and 180),
  notes                 text check (notes is null or char_length(notes) <= 2000),
  extras                jsonb not null default '{}'::jsonb check (jsonb_typeof(extras) = 'object'),
  excluded              boolean not null default false,
  created_at            timestamptz not null default now(),
  constraint lat_lng_both_or_neither check ((lat is null) = (lng is null))
);

create table public.dumpling_entries (
  id            uuid primary key default gen_random_uuid(),
  visit_id      uuid not null references public.restaurant_visits(id) on delete restrict,
  player_id     uuid not null references public.players(id),
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  -- Normalized key for "unique dumplings" counting in Stage 2:
  -- "  Pork  XLB " and "pork xlb" collapse to the same key.
  name_key      text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  count         integer  not null check (count between 1 and 500),
  final_rating  smallint not null check (final_rating between 1 and 5),
  notes         text check (notes is null or char_length(notes) <= 2000),
  extras        jsonb not null default '{}'::jsonb check (jsonb_typeof(extras) = 'object'),
  excluded      boolean not null default false,
  created_at    timestamptz not null default now()
);

create index on public.restaurant_visits (created_at desc);
create index on public.restaurant_visits (player_id);
create index on public.dumpling_entries  (visit_id);
create index on public.dumpling_entries  (player_id);

-- Admins: add your and Winni's auth user ids here (Stage 4).
create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Write path (I2, I4, I5)
-- ---------------------------------------------------------------------

create function public.submit_visit(
  p_player_id             uuid,
  p_nickname              text,
  p_client_submission_id  uuid,
  p_visit                 jsonb,
  p_dumplings             jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id   uuid;
  v_n    int;
  d      jsonb;
begin
  -- I4: a retry of an already-committed submission returns the original id.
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

  insert into restaurant_visits
    (client_submission_id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, extras)
  values (
    p_client_submission_id,
    p_player_id,
    btrim(p_nickname),
    btrim(p_visit->>'restaurant_name'),
    nullif(btrim(p_visit->>'location_text'), ''),
    (p_visit->>'lat')::double precision,
    (p_visit->>'lng')::double precision,
    nullif(btrim(p_visit->>'notes'), ''),
    coalesce(p_visit->'extras', '{}'::jsonb)
  )
  returning id into v_id;

  for d in select value from jsonb_array_elements(p_dumplings) loop
    insert into dumpling_entries (visit_id, player_id, name, count, final_rating, notes, extras)
    values (
      v_id,
      p_player_id,
      btrim(d->>'name'),
      (d->>'count')::int,
      (d->>'final_rating')::smallint,
      nullif(btrim(d->>'notes'), ''),
      coalesce(d->'extras', '{}'::jsonb)
    );
  end loop;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Permissions (I1, I2, I3)
-- ---------------------------------------------------------------------

alter table public.players           enable row level security;
alter table public.restaurant_visits enable row level security;
alter table public.dumpling_entries  enable row level security;
alter table public.admins            enable row level security;

-- Supabase grants everything to anon/authenticated by default; take it back.
revoke all on public.players, public.restaurant_visits, public.dumpling_entries, public.admins
  from anon, authenticated;

-- Everyone can read game data (feed + leaderboard are public at the party).
grant select on public.players, public.restaurant_visits, public.dumpling_entries to anon, authenticated;
create policy "read all" on public.players           for select to anon, authenticated using (true);
create policy "read all" on public.restaurant_visits for select to anon, authenticated using (true);
create policy "read all" on public.dumpling_entries  for select to anon, authenticated using (true);

-- I3: only the `excluded` column is updatable, only by admins.
grant update (excluded) on public.restaurant_visits, public.dumpling_entries to authenticated;
create policy "admins toggle excluded" on public.restaurant_visits
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins toggle excluded" on public.dumpling_entries
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Admins can see who the admins are; nobody can edit the list from the client.
grant select on public.admins to authenticated;
create policy "admins read admins" on public.admins for select to authenticated using (public.is_admin());

revoke all on function public.submit_visit(uuid, text, uuid, jsonb, jsonb) from public;
grant execute on function public.submit_visit(uuid, text, uuid, jsonb, jsonb) to anon, authenticated;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;
