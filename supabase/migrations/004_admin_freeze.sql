-- =====================================================================
-- Dumplingathon: site settings, freeze switch with timer, admin editing
-- Run AFTER 003_bingo.sql. Paste into Supabase → SQL Editor → Run.
-- NON-DESTRUCTIVE and safe to re-run (never overwrites text you've edited
-- or the current freeze state).
--
-- Invariants:
--   S1. Exactly one settings row (id = 1).
--   S2. Freeze state = `frozen`, flipped once `flip_at` has passed:
--         live = (flip_at passed) ? frozen : not frozen
--       So a single timer can either OPEN the game (frozen + flip_at) or
--       CLOSE it (live + flip_at). The server's clock decides, never a phone's.
--   S3. While frozen, NO player write succeeds: new dumpling submissions,
--       dealing bingo boards, marking/unmarking squares. Enforced by triggers
--       on the tables, so every write path is covered, including any added
--       later. Admins are exempt (they can still moderate while frozen).
--       Reads are never blocked: leaderboards/standings stay viewable.
--   S4. Only admins can edit settings and the bingo challenge list.
--       Challenge numbers can't be changed or deleted (boards reference them).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  id              smallint primary key default 1 check (id = 1),                -- S1
  home_blurb      text not null default '' check (char_length(home_blurb) <= 5000),
  dumpling_rules  jsonb not null default '[]'::jsonb check (jsonb_typeof(dumpling_rules) = 'array'),
  frozen          boolean not null default true,     -- starts frozen: link people before the game
  flip_at         timestamptz,
  updated_at      timestamptz not null default now()
);

insert into public.app_settings (id, home_blurb, dumpling_rules) values (
  1,
  E'Welcome to Winni''s birthday Dumplingathon! 🥟\n\nEat dumplings, log every one here, and climb the leaderboard. Play dumpling bingo along the way.\n\n(Hosts: edit this text on the admin page → Home.)',
  '["Log every kind of dumpling you eat, with how many you ate.", "One entry per restaurant visit: add each dumpling kind as its own card.", "Photos are optional but encouraged.", "The hosts can un-count entries that break the rules.", "(Hosts: edit these rules on the admin page → Submission.)"]'::jsonb
) on conflict (id) do nothing;

create or replace function public._touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;
drop trigger if exists app_settings_touch on public.app_settings;
create trigger app_settings_touch before update on public.app_settings
  for each row execute function public._touch_updated_at();

-- S2
create or replace function public.game_is_live() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case when flip_at is not null and now() >= flip_at then frozen else not frozen end
       from app_settings where id = 1),
    false);
$$;

-- One round trip for clients: settings + effective state + server clock
-- (the client uses server_now to correct its countdown for phone clock drift).
create or replace function public.get_app_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'home_blurb', s.home_blurb,
    'dumpling_rules', s.dumpling_rules,
    'frozen', s.frozen,
    'flip_at', s.flip_at,
    'updated_at', s.updated_at,
    'live', public.game_is_live(),
    'server_now', now())
  from app_settings s where s.id = 1;
$$;

-- ---------------------------------------------------------------------
-- S3: freeze enforcement
-- ---------------------------------------------------------------------
create or replace function public._assert_game_live() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.game_is_live() and not public.is_admin() then
    raise exception 'The game is frozen right now. Check the Home tab for when it opens.';
  end if;
  return new;
end;
$$;

drop trigger if exists freeze_guard on public.restaurant_visits;
create trigger freeze_guard before insert on public.restaurant_visits
  for each row execute function public._assert_game_live();

drop trigger if exists freeze_guard on public.bingo_boards;
create trigger freeze_guard before insert on public.bingo_boards
  for each row execute function public._assert_game_live();

drop trigger if exists freeze_guard on public.bingo_completions;
create trigger freeze_guard before insert or update on public.bingo_completions
  for each row execute function public._assert_game_live();

-- ---------------------------------------------------------------------
-- Permissions (S4)
-- ---------------------------------------------------------------------
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
grant update (home_blurb, dumpling_rules, frozen, flip_at) on public.app_settings to authenticated;

drop policy if exists "read all" on public.app_settings;
drop policy if exists "admins update" on public.app_settings;
create policy "read all" on public.app_settings for select to anon, authenticated using (true);
create policy "admins update" on public.app_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Bingo challenge list: admins can add challenges and edit text / active. No number edits, no deletes.
grant insert (number, text, active) on public.bingo_challenges to authenticated;
grant update (text, active)         on public.bingo_challenges to authenticated;
drop policy if exists "admins insert" on public.bingo_challenges;
drop policy if exists "admins update" on public.bingo_challenges;
create policy "admins insert" on public.bingo_challenges
  for insert to authenticated with check (public.is_admin());
create policy "admins update" on public.bingo_challenges
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on function public.game_is_live()      from public;
revoke all on function public.get_app_state()     from public;
revoke all on function public._assert_game_live() from public, anon, authenticated;
revoke all on function public._touch_updated_at() from public, anon, authenticated;
grant execute on function public.game_is_live()  to anon, authenticated;
grant execute on function public.get_app_state() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Realtime: freeze flips and text edits reach open phones immediately
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings') then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Shared admin login (password-only on /admin). After creating the user
-- admin@dumplingathon.com in Authentication → Users, run:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'admin@dumplingathon.com'
--   on conflict do nothing;
-- ---------------------------------------------------------------------
