-- =====================================================================
-- Dumplingathon: PIN accounts, deny + resubmit, bingo self-pick (64 challenges),
-- dumpling-linked bingo challenges.
-- Run AFTER 004_admin_freeze.sql. Paste into Supabase → SQL Editor → Run.
-- NON-DESTRUCTIVE and safe to re-run. Existing players/entries/boards are kept.
--
-- Invariants:
--   A1. Nicknames are unique, case-insensitively. (Existing duplicates are
--       renamed once, e.g. a second "S" becomes "S 2".)
--   A2. A player is a nickname + 4-digit PIN. PINs are stored only as bcrypt
--       hashes in a table no client can read. Signing in returns a random
--       session token; nothing about the device is stored.
--   A3. Every player write takes a session token and the server derives the
--       player from it. The old functions that trusted a client-sent
--       player_id are DROPPED.
--   A4. 5 wrong PINs lock that nickname for 5 minutes (brute-force guard).
--   A5. Existing players without a PIN are claimed by the first sign-in with
--       their nickname (that sign-in sets the PIN). Admins can reset a PIN.
--   R1. No "approve": everything counts until a host denies it. Denied rows stay
--       visible (crossed out). The owner can edit a denied dumpling visit and
--       resubmit: the visit counts again, old entries are kept but marked
--       `replaced` (never deleted). A denied bingo square can be re-marked.
--   B7. Players pick their own 16 numbers (or randomize), then lock in:
--       bingo_lock_board() validates 16 distinct active challenge numbers.
--   B8. Challenges with requires_dumpling can only be completed by logging a
--       dumpling for them; that square counts only while the linked dumpling
--       entry counts.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- A1: unique nicknames
-- ---------------------------------------------------------------------
with d as (
  select id, row_number() over (partition by lower(btrim(nickname)) order by created_at, id) as rn
  from public.players
)
update public.players p set nickname = left(btrim(p.nickname), 36) || ' ' || d.rn
from d where d.id = p.id and d.rn > 1;

create unique index if not exists players_nickname_unique on public.players (lower(btrim(nickname)));

-- ---------------------------------------------------------------------
-- A2: secrets + sessions (no client access at all)
-- ---------------------------------------------------------------------
create table if not exists public.player_secrets (
  player_id        uuid primary key references public.players(id) on delete cascade,
  pin_hash         text,
  failed_attempts  integer not null default 0,
  locked_until     timestamptz
);
create table if not exists public.player_sessions (
  token       uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists player_sessions_player on public.player_sessions (player_id);
alter table public.player_secrets  enable row level security;
alter table public.player_sessions enable row level security;
revoke all on public.player_secrets, public.player_sessions from anon, authenticated;

create or replace function public._player_from_token(p_token uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select player_id into v from player_sessions where token = p_token;
  if v is null then raise exception 'Please sign in again.'; end if;
  return v;
end;
$$;

create or replace function public._clean_nickname(p text) returns text
language sql immutable as $$ select btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')) $$;

-- Sign in / sign up in one call. Returns JSON (never raises on a wrong PIN,
-- so the failed-attempt counter is actually saved).
--   status: 'new' (nickname free; call again with p_create=true), 'created',
--           'claimed' (existing player had no PIN), 'welcome_back'
create or replace function public.player_enter(p_nickname text, p_pin text, p_create boolean default false)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nick   text := public._clean_nickname(p_nickname);
  v_id     uuid;
  v_hash   text;
  v_fails  int;
  v_lock   timestamptz;
  v_status text;
  v_token  uuid;
begin
  if char_length(v_nick) < 1 or char_length(v_nick) > 40 then
    return json_build_object('ok', false, 'error', 'Nickname must be 1–40 characters.');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return json_build_object('ok', false, 'error', 'PIN must be exactly 4 digits.');
  end if;

  select p.id, s.pin_hash, coalesce(s.failed_attempts, 0), s.locked_until
    into v_id, v_hash, v_fails, v_lock
  from players p left join player_secrets s on s.player_id = p.id
  where lower(btrim(p.nickname)) = lower(v_nick)
  for update of p;

  if v_id is null then
    if not coalesce(p_create, false) then
      return json_build_object('ok', false, 'status', 'new', 'nickname', v_nick);
    end if;
    insert into players (id, nickname) values (gen_random_uuid(), v_nick) returning id into v_id;
    insert into player_secrets (player_id, pin_hash) values (v_id, crypt(p_pin, gen_salt('bf', 8)));
    v_status := 'created';
  elsif v_lock is not null and v_lock > now() then
    return json_build_object('ok', false, 'error', 'Too many wrong PINs for that nickname. Try again in a few minutes.');
  elsif v_hash is null then                                                     -- A5
    insert into player_secrets (player_id, pin_hash) values (v_id, crypt(p_pin, gen_salt('bf', 8)))
    on conflict (player_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null;
    v_status := 'claimed';
  elsif crypt(p_pin, v_hash) <> v_hash then                                     -- A4
    update player_secrets
       set failed_attempts = case when v_fails + 1 >= 5 then 0 else v_fails + 1 end,
           locked_until    = case when v_fails + 1 >= 5 then now() + interval '5 minutes' else null end
     where player_id = v_id;
    return json_build_object('ok', false, 'error', 'Wrong PIN for that nickname. If it isn''t yours, pick a different nickname.');
  else
    update player_secrets set failed_attempts = 0, locked_until = null where player_id = v_id;
    v_status := 'welcome_back';
  end if;

  insert into player_sessions (player_id) values (v_id) returning token into v_token;
  return json_build_object('ok', true, 'status', v_status, 'token', v_token, 'player_id', v_id,
    'nickname', (select nickname from players where id = v_id));
end;
$$;

create or replace function public.player_rename(p_token uuid, p_nickname text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_nick   text := public._clean_nickname(p_nickname);
begin
  if char_length(v_nick) < 1 or char_length(v_nick) > 40 then
    return json_build_object('ok', false, 'error', 'Nickname must be 1–40 characters.');
  end if;
  if exists (select 1 from players where lower(btrim(nickname)) = lower(v_nick) and id <> v_player) then
    return json_build_object('ok', false, 'error', 'That nickname is taken.');
  end if;
  update players set nickname = v_nick, updated_at = now() where id = v_player;
  return json_build_object('ok', true, 'nickname', v_nick);
end;
$$;

create or replace function public.player_sign_out(p_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from player_sessions where token = p_token;
$$;

create or replace function public.admin_set_pin(p_player_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits.'; end if;
  insert into player_secrets (player_id, pin_hash) values (p_player_id, crypt(p_pin, gen_salt('bf', 8)))
  on conflict (player_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null;
  delete from player_sessions where player_id = p_player_id;   -- signs out anyone using the old PIN
end;
$$;

create or replace function public.admin_rename_player(p_player_id uuid, p_nickname text) returns void
language plpgsql security definer set search_path = public as $$
declare v_nick text := public._clean_nickname(p_nickname);
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if char_length(v_nick) < 1 or char_length(v_nick) > 40 then raise exception 'Nickname must be 1–40 characters.'; end if;
  if exists (select 1 from players where lower(btrim(nickname)) = lower(v_nick) and id <> p_player_id) then
    raise exception 'That nickname is taken.';
  end if;
  update players set nickname = v_nick, updated_at = now() where id = p_player_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Columns for resubmit + linked challenges
-- ---------------------------------------------------------------------
alter table public.dumpling_entries  add column if not exists replaced boolean not null default false;
alter table public.restaurant_visits add column if not exists edited_at timestamptz;
alter table public.bingo_completions add column if not exists dumpling_entry_id uuid references public.dumpling_entries(id);
alter table public.bingo_challenges  add column if not exists requires_dumpling boolean not null default false;

-- 64 challenges (placeholders for any number not filled in yet; never overwrites text)
insert into public.bingo_challenges (number, text)
select n, format('Challenge #%s (edit me on the admin page → Bingo)', n)
from generate_series(1, 64) n
on conflict (number) do nothing;

-- Freeze guard also covers new dumpling rows (edit + resubmit inserts entries).
drop trigger if exists freeze_guard on public.dumpling_entries;
create trigger freeze_guard before insert on public.dumpling_entries
  for each row execute function public._assert_game_live();

-- ---------------------------------------------------------------------
-- A3: drop every write path that trusted a client player_id
-- ---------------------------------------------------------------------
drop function if exists public.submit_visit(uuid, text, uuid, jsonb, jsonb);
drop function if exists public.bingo_get_or_create_board(uuid, text);
drop function if exists public.bingo_mark(uuid, integer, text, text);
drop function if exists public.bingo_unmark(uuid, integer);

-- ---------------------------------------------------------------------
-- Bingo internals
-- ---------------------------------------------------------------------
-- Mark / re-mark one square. Re-marking a retracted or DENIED square resubmits it:
-- it counts again from now (R1).
create or replace function public._bingo_complete(p_player uuid, p_position integer, p_entry uuid, p_photo text, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_board uuid;
  v_row   bingo_completions%rowtype;
begin
  select id into v_board from bingo_boards where player_id = p_player;
  if v_board is null then raise exception 'Lock in a bingo board first (Bingo tab).'; end if;
  if p_position is null or p_position < 0 or p_position > 15 then
    raise exception 'Square must be 0..15, got %', p_position;
  end if;

  select * into v_row from bingo_completions where board_id = v_board and position = p_position for update;
  if not found then
    insert into bingo_completions (board_id, player_id, position, photo_path, note, dumpling_entry_id)
    values (v_board, p_player, p_position, p_photo, p_note, p_entry)
    returning * into v_row;
  elsif v_row.retracted or v_row.excluded then
    update bingo_completions
       set retracted = false, excluded = false, completed_at = now(),
           photo_path = p_photo, note = p_note, dumpling_entry_id = p_entry
     where id = v_row.id returning * into v_row;
  else
    update bingo_completions
       set photo_path = coalesce(p_photo, photo_path), note = coalesce(p_note, note),
           dumpling_entry_id = coalesce(p_entry, dumpling_entry_id)
     where id = v_row.id returning * into v_row;
  end if;
  return v_row.id;
end;
$$;

-- Insert a visit's dumpling entries (shared by submit + edit). An entry may carry
-- "bingo_position": 0..15 to complete that square on the player's board (B8).
create or replace function public._insert_entries(p_visit uuid, p_player uuid, p_dumplings jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  d       jsonb;
  v_i     int := 0;
  v_photo text;
  v_entry uuid;
begin
  if p_dumplings is null or jsonb_typeof(p_dumplings) <> 'array' then
    raise exception 'dumplings must be a JSON array';
  end if;
  if jsonb_array_length(p_dumplings) < 1 or jsonb_array_length(p_dumplings) > 30 then
    raise exception 'need 1..30 dumpling entries, got %', jsonb_array_length(p_dumplings);
  end if;
  for d in select value from jsonb_array_elements(p_dumplings) loop
    v_i := v_i + 1;
    v_photo := nullif(btrim(d->>'photo_path'), '');
    perform _assert_photo(v_photo, p_player, format('Dumpling #%s', v_i));
    insert into dumpling_entries (visit_id, player_id, name, count, final_rating, notes, photo_path, extras)
    values (p_visit, p_player, btrim(d->>'name'), (d->>'count')::int, (d->>'final_rating')::smallint,
            nullif(btrim(d->>'notes'), ''), v_photo, coalesce(d->'extras', '{}'::jsonb))
    returning id into v_entry;
    if nullif(d->>'bingo_position', '') is not null then
      perform _bingo_complete(p_player, (d->>'bingo_position')::int, v_entry, v_photo, null);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Player write path (token-based)
-- ---------------------------------------------------------------------
create or replace function public.submit_visit(p_token uuid, p_client_submission_id uuid, p_visit jsonb, p_dumplings jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_id     uuid;
  v_photo  text;
begin
  select id into v_id from restaurant_visits where client_submission_id = p_client_submission_id;   -- I4
  if v_id is not null then return v_id; end if;
  if p_client_submission_id is null then raise exception 'client_submission_id is required'; end if;
  if p_visit is null or jsonb_typeof(p_visit) <> 'object' then raise exception 'visit must be a JSON object'; end if;

  v_photo := nullif(btrim(p_visit->>'photo_path'), '');
  perform _assert_photo(v_photo, v_player, 'Restaurant');

  insert into restaurant_visits
    (client_submission_id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, photo_path, extras)
  select p_client_submission_id, v_player, p.nickname,
         btrim(p_visit->>'restaurant_name'), nullif(btrim(p_visit->>'location_text'), ''),
         (p_visit->>'lat')::double precision, (p_visit->>'lng')::double precision,
         nullif(btrim(p_visit->>'notes'), ''), v_photo, coalesce(p_visit->'extras', '{}'::jsonb)
  from players p where p.id = v_player
  returning id into v_id;

  perform _insert_entries(v_id, v_player, p_dumplings);
  return v_id;
end;
$$;

-- R1: edit + resubmit a DENIED visit (or one with a denied dumpling).
create or replace function public.edit_visit(p_token uuid, p_visit_id uuid, p_visit jsonb, p_dumplings jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v        restaurant_visits%rowtype;
  v_photo  text;
begin
  select * into v from restaurant_visits where id = p_visit_id for update;
  if not found or v.player_id <> v_player then raise exception 'That entry isn''t yours.'; end if;
  if not (v.excluded or exists (select 1 from dumpling_entries where visit_id = v.id and excluded and not replaced)) then
    raise exception 'Only entries the hosts denied can be edited.';
  end if;
  if p_visit is null or jsonb_typeof(p_visit) <> 'object' then raise exception 'visit must be a JSON object'; end if;

  v_photo := nullif(btrim(p_visit->>'photo_path'), '');
  perform _assert_photo(v_photo, v_player, 'Restaurant');

  update restaurant_visits set
    restaurant_name = btrim(p_visit->>'restaurant_name'),
    location_text   = nullif(btrim(p_visit->>'location_text'), ''),
    lat             = (p_visit->>'lat')::double precision,
    lng             = (p_visit->>'lng')::double precision,
    notes           = nullif(btrim(p_visit->>'notes'), ''),
    photo_path      = v_photo,
    extras          = coalesce(p_visit->'extras', '{}'::jsonb),
    excluded        = false,
    edited_at       = now()
  where id = v.id;

  update dumpling_entries set replaced = true where visit_id = v.id and not replaced;
  perform _insert_entries(v.id, v_player, p_dumplings);
  return v.id;
end;
$$;

create or replace function public.bingo_lock_board(p_token uuid, p_numbers integer[])
returns table (board_id uuid, numbers integer[], excluded boolean, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  if exists (select 1 from bingo_boards b where b.player_id = v_player) then
    raise exception 'Your board is already locked in.';
  end if;
  if p_numbers is null or cardinality(p_numbers) <> 16 or array_position(p_numbers, null) is not null then
    raise exception 'Pick exactly 16 numbers.';
  end if;
  if (select count(distinct x) from unnest(p_numbers) x) <> 16 then
    raise exception 'All 16 numbers must be different.';
  end if;
  if exists (select 1 from unnest(p_numbers) x
             where not exists (select 1 from bingo_challenges c where c.number = x and c.active)) then
    raise exception 'Some of those numbers aren''t available challenges.';
  end if;
  insert into bingo_boards (player_id, numbers) values (v_player, p_numbers);
  return query select b.id, b.numbers, b.excluded, b.created_at from bingo_boards b where b.player_id = v_player;
end;
$$;

create or replace function public.bingo_mark(p_token uuid, p_position integer, p_photo_path text, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_photo  text := nullif(btrim(p_photo_path), '');
  v_needs  boolean;
begin
  select c.requires_dumpling into v_needs
  from bingo_boards b join bingo_challenges c on c.number = b.numbers[p_position + 1]
  where b.player_id = v_player;
  if coalesce(v_needs, false) then
    raise exception 'This challenge is completed by logging a dumpling for it (Log tab).';   -- B8
  end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  return _bingo_complete(v_player, p_position, null, v_photo, nullif(btrim(p_note), ''));
end;
$$;

create or replace function public.bingo_unmark(p_token uuid, p_position integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  update bingo_completions c set retracted = true
  from bingo_boards b
  where b.id = c.board_id and b.player_id = v_player and c.position = p_position;
end;
$$;

-- ---------------------------------------------------------------------
-- Views (I8 + R1 + B8)
-- ---------------------------------------------------------------------
drop view if exists public.leaderboard;
drop view if exists public.counted_entries;
create view public.counted_entries with (security_invoker = true) as
select e.id, e.visit_id, e.player_id, e.name, e.name_key, e.count, e.final_rating, e.created_at
from public.dumpling_entries e
join public.restaurant_visits v on v.id = e.visit_id
where not e.excluded and not e.replaced and not v.excluded;

create view public.leaderboard with (security_invoker = true) as
select p.id as player_id, p.nickname,
       coalesce(sum(c.count), 0)::int  as total_dumplings,
       count(distinct c.name_key)::int as unique_dumplings,
       count(distinct c.visit_id)::int as visits,
       max(c.created_at)               as last_counted_at
from public.players p
left join public.counted_entries c on c.player_id = p.id
group by p.id, p.nickname;

drop view if exists public.bingo_standings;
drop view if exists public.bingo_counted;
create view public.bingo_counted with (security_invoker = true) as
select c.board_id, c.position, c.completed_at
from public.bingo_completions c
join public.bingo_boards b on b.id = c.board_id
left join public.dumpling_entries e on e.id = c.dumpling_entry_id
left join public.restaurant_visits v on v.id = e.visit_id
where not c.retracted and not c.excluded and not b.excluded
  and (c.dumpling_entry_id is null or (not e.excluded and not e.replaced and not v.excluded));

create view public.bingo_standings with (security_invoker = true) as
with line_status as (
  select b.id as board_id, l.line_id, count(k.position) as n, max(k.completed_at) as done_at
  from public.bingo_boards b
  cross join public.bingo_lines l
  left join public.bingo_counted k on k.board_id = b.id and k.position = any (l.positions)
  group by b.id, l.line_id
),
per_board as (
  select board_id, count(*) filter (where n = 4)::int as bingos, min(done_at) filter (where n = 4) as first_bingo_at
  from line_status group by board_id
),
squares as (
  select board_id, count(*)::int as completed, max(completed_at) as last_at
  from public.bingo_counted group by board_id
)
select b.id as board_id, b.player_id, p.nickname, b.numbers, b.excluded,
       coalesce(s.completed, 0) as completed, coalesce(pb.bingos, 0) as bingos, pb.first_bingo_at,
       case when s.completed = 16 then s.last_at end as blackout_at, s.last_at
from public.bingo_boards b
join public.players p on p.id = b.player_id
left join per_board pb on pb.board_id = b.id
left join squares s    on s.board_id = b.id;

grant select on public.counted_entries, public.leaderboard, public.bingo_counted, public.bingo_standings to anon, authenticated;

-- ---------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------
grant insert (number, text, active, requires_dumpling) on public.bingo_challenges to authenticated;
grant update (text, active, requires_dumpling)         on public.bingo_challenges to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public._player_from_token(uuid)', 'public._bingo_complete(uuid, integer, uuid, text, text)',
    'public._insert_entries(uuid, uuid, jsonb)', 'public._clean_nickname(text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.player_enter(text, text, boolean)', 'public.player_rename(uuid, text)', 'public.player_sign_out(uuid)',
    'public.admin_set_pin(uuid, text)', 'public.admin_rename_player(uuid, text)',
    'public.submit_visit(uuid, uuid, jsonb, jsonb)', 'public.edit_visit(uuid, uuid, jsonb, jsonb)',
    'public.bingo_lock_board(uuid, integer[])', 'public.bingo_mark(uuid, integer, text, text)',
    'public.bingo_unmark(uuid, integer)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

-- Realtime: renames refresh names in feeds/leaderboards.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'players') then
    alter publication supabase_realtime add table public.players;
  end if;
end $$;
