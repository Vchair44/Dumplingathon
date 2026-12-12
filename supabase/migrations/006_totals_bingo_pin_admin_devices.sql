-- =====================================================================
-- Dumplingathon: site-wide dumpling total, bingo location pins,
-- admin device allowlist.
-- Run AFTER 005. Paste into Supabase → SQL Editor → Run.
-- NON-DESTRUCTIVE and safe to re-run.
--
-- Invariants:
--   T1. site_totals.total_dumplings = sum of counted dumplings (same rules
--       as the leaderboard: denied/replaced rows don't count).
--   P1. A bingo completion may carry a pin (lat/lng, both or neither) and a
--       readable address.
--   D1. Admin = (signed in as a user in public.admins) AND (the request comes
--       from an approved, non-revoked device). The device is identified by a
--       random key the /admin page keeps in that browser and sends as the
--       x-admin-device header; only its SHA-256 hash is stored.
--   D2. While enrollment is open, a new admin device is approved on first
--       sign-in. Once locked, new devices are recorded as pending and need
--       approval from an already-approved device.
--   D3. Every admin power goes through is_admin(), so the device check covers
--       moderation, settings, challenges, PIN resets and the freeze bypass.
--   Recovery if you lock yourselves out: run in the SQL Editor
--       update public.app_settings set admin_enrollment_open = true;
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- T1: running total
-- ---------------------------------------------------------------------
drop view if exists public.site_totals;
create view public.site_totals with (security_invoker = true) as
select coalesce(sum(count), 0)::int as total_dumplings,
       count(distinct player_id)::int as eaters
from public.counted_entries;
grant select on public.site_totals to anon, authenticated;

-- ---------------------------------------------------------------------
-- P1: bingo location pins
-- ---------------------------------------------------------------------
alter table public.bingo_completions add column if not exists lat double precision;
alter table public.bingo_completions add column if not exists lng double precision;
alter table public.bingo_completions add column if not exists location_text text;
alter table public.bingo_completions drop constraint if exists completion_pin_valid;
alter table public.bingo_completions add constraint completion_pin_valid check (
  (lat is null) = (lng is null)
  and (lat is null or (lat between -90 and 90 and lng between -180 and 180))
  and (location_text is null or char_length(location_text) <= 200));

drop function if exists public.bingo_mark(uuid, integer, text, text);
drop function if exists public._bingo_complete(uuid, integer, uuid, text, text);

create or replace function public._bingo_complete(
  p_player uuid, p_position integer, p_entry uuid, p_photo text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_board uuid;
  v_row   bingo_completions%rowtype;
  v_loc   text := nullif(btrim(p_location), '');
begin
  select id into v_board from bingo_boards where player_id = p_player;
  if v_board is null then raise exception 'Lock in a bingo board first (Bingo tab).'; end if;
  if p_position is null or p_position < 0 or p_position > 15 then
    raise exception 'Square must be 0..15, got %', p_position;
  end if;

  select * into v_row from bingo_completions where board_id = v_board and position = p_position for update;
  if not found then
    insert into bingo_completions (board_id, player_id, position, photo_path, note, dumpling_entry_id, lat, lng, location_text)
    values (v_board, p_player, p_position, p_photo, p_note, p_entry, p_lat, p_lng, v_loc)
    returning * into v_row;
  elsif v_row.retracted or v_row.excluded then
    update bingo_completions
       set retracted = false, excluded = false, completed_at = now(),
           photo_path = p_photo, note = p_note, dumpling_entry_id = p_entry,
           lat = p_lat, lng = p_lng, location_text = v_loc
     where id = v_row.id returning * into v_row;
  else
    update bingo_completions
       set photo_path = coalesce(p_photo, photo_path), note = coalesce(p_note, note),
           dumpling_entry_id = coalesce(p_entry, dumpling_entry_id),
           lat = coalesce(p_lat, lat), lng = case when p_lat is null then lng else p_lng end,
           location_text = coalesce(v_loc, location_text)
     where id = v_row.id returning * into v_row;
  end if;
  return v_row.id;
end;
$$;

-- Same as 005, recreated so it calls the new _bingo_complete.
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

create or replace function public.bingo_mark(
  p_token uuid, p_position integer, p_photo_path text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null)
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
    raise exception 'This challenge is completed by logging a dumpling for it (Log tab).';
  end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Location needs both latitude and longitude.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  return _bingo_complete(v_player, p_position, null, v_photo, nullif(btrim(p_note), ''), p_lat, p_lng, p_location);
end;
$$;

-- ---------------------------------------------------------------------
-- D1–D3: admin device allowlist
-- ---------------------------------------------------------------------
alter table public.app_settings add column if not exists admin_enrollment_open boolean not null default true;

create table if not exists public.admin_devices (
  id          uuid primary key default gen_random_uuid(),
  key_hash    text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  label       text not null default 'Device' check (char_length(label) between 1 and 60),
  approved    boolean not null default false,
  revoked     boolean not null default false,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz
);

-- Hash of the x-admin-device header on THIS request ('' if absent).
create or replace function public._request_device_hash() returns text
language sql stable security definer set search_path = public, extensions as $$
  select encode(digest(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-admin-device', ''), 'sha256'), 'hex');
$$;

create or replace function public._is_admin_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

-- D3: same signature as before, so every existing policy/function picks this up.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public._is_admin_user()
     and exists (select 1 from admin_devices d
                 where d.key_hash = public._request_device_hash() and d.approved and not d.revoked);
$$;

-- Called by /admin after password sign-in. Registers this device (D2) and reports status.
create or replace function public.admin_register_device(p_device_key text, p_label text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
  v_dev  admin_devices%rowtype;
  v_open boolean;
begin
  if not public._is_admin_user() then
    return json_build_object('admin', false, 'approved', false);
  end if;
  if p_device_key is null or char_length(p_device_key) < 32 then
    raise exception 'Invalid device key';
  end if;
  v_hash := encode(digest(p_device_key, 'sha256'), 'hex');
  select coalesce(admin_enrollment_open, true) into v_open from app_settings where id = 1;

  insert into admin_devices (key_hash, label, approved, created_by)
  values (v_hash, left(coalesce(nullif(btrim(p_label), ''), 'Device'), 60), coalesce(v_open, true), auth.uid())
  on conflict (key_hash) do update set last_seen = now()
  returning * into v_dev;

  return json_build_object('admin', true, 'approved', v_dev.approved and not v_dev.revoked,
    'revoked', v_dev.revoked, 'code', upper(left(v_hash, 8)), 'enrollment_open', coalesce(v_open, true));
end;
$$;

alter table public.admin_devices enable row level security;
revoke all on public.admin_devices from anon, authenticated;
grant select on public.admin_devices to authenticated;
grant update (label, approved, revoked) on public.admin_devices to authenticated;
drop policy if exists "admins read devices" on public.admin_devices;
drop policy if exists "admins manage devices" on public.admin_devices;
create policy "admins read devices" on public.admin_devices for select to authenticated using (public.is_admin());
create policy "admins manage devices" on public.admin_devices
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

grant update (admin_enrollment_open) on public.app_settings to authenticated;

-- get_app_state also reports enrollment (for the admin Devices card).
create or replace function public.get_app_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'home_blurb', s.home_blurb, 'dumpling_rules', s.dumpling_rules, 'frozen', s.frozen, 'flip_at', s.flip_at,
    'updated_at', s.updated_at, 'live', public.game_is_live(), 'server_now', now(),
    'admin_enrollment_open', s.admin_enrollment_open)
  from app_settings s where s.id = 1;
$$;

-- ---------------------------------------------------------------------
-- Function permissions
-- ---------------------------------------------------------------------
revoke all on function public._bingo_complete(uuid, integer, uuid, text, text, double precision, double precision, text) from public, anon, authenticated;
revoke all on function public._insert_entries(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public._request_device_hash() from public, anon, authenticated;
revoke all on function public._is_admin_user() from public, anon, authenticated;
revoke all on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text) from public;
grant execute on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text) to anon, authenticated;
revoke all on function public.admin_register_device(text, text) from public, anon;
grant execute on function public.admin_register_device(text, text) to authenticated;
