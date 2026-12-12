-- =====================================================================
-- 008: game window (replaces the single flip timer)
--
-- Hosts get four controls (admin → Home):
--   Freeze now           frozen = true,  open_at = null, close_at = null
--   Live now             frozen = false, open_at = null, close_at = null
--   Live now for X       frozen = false, open_at = null, close_at = now + X
--   Scheduled window     frozen = false, open_at = start, close_at = end (end may be null)
--
-- Invariants:
--   S2' live = not frozen
--              and (open_at  is null or now() >= open_at)
--              and (close_at is null or now() <  close_at)
--       evaluated on the SERVER clock (game_is_live). `flip_at` is no longer read.
--   S2'' close_at > open_at whenever both are set (CHECK).
--   S3  (unchanged) the freeze triggers call game_is_live(), so every player write
--       is blocked outside the window; admins are exempt; reads are never blocked.
--   M1  Migration keeps the CURRENT behaviour: a pending flip_at timer becomes the
--       equivalent open_at / close_at, a passed one is folded into `frozen`, and
--       flip_at is cleared. Re-running is a no-op (flip_at is then null).
--
-- Non-destructive (flip_at column kept, just unused) and safe to re-run.
-- ⚠ Push the new code right after running this: the old admin page still writes
--   flip_at, which no longer does anything, and the old page shows the wrong countdown.
-- =====================================================================

alter table public.app_settings add column if not exists open_at  timestamptz;
alter table public.app_settings add column if not exists close_at timestamptz;

alter table public.app_settings drop constraint if exists app_settings_window_order;
alter table public.app_settings add  constraint app_settings_window_order
  check (open_at is null or close_at is null or close_at > open_at);

-- M1: convert a legacy flip timer (old rule: live = passed ? frozen : not frozen).
update public.app_settings set
  frozen   = case when now() >= flip_at then not frozen else false end,
  open_at  = case when now() <  flip_at and frozen     then flip_at else null end,
  close_at = case when now() <  flip_at and not frozen then flip_at else null end,
  flip_at  = null
where id = 1 and flip_at is not null;

-- S2' (signature unchanged: the freeze triggers and grants keep working).
create or replace function public.game_is_live() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select not frozen
            and (open_at  is null or now() >= open_at)
            and (close_at is null or now() <  close_at)
       from app_settings where id = 1),
    false);
$$;

create or replace function public.get_app_state() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'home_blurb', s.home_blurb, 'dumpling_rules', s.dumpling_rules,
    'frozen', s.frozen, 'open_at', s.open_at, 'close_at', s.close_at,
    'updated_at', s.updated_at, 'live', public.game_is_live(), 'server_now', now(),
    'admin_enrollment_open', s.admin_enrollment_open)
  from app_settings s where s.id = 1;
$$;

-- Admins edit the window like the other settings columns (row policy "admins update" applies).
grant update (open_at, close_at) on public.app_settings to authenticated;
