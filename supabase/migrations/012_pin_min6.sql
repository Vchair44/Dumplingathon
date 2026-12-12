-- =====================================================================
-- 012: PINs are 6-12 digits. Old 4-digit PINs still sign in, then must be upgraded.
-- Non-destructive and re-runnable. Run together with the code push (P4 blocks writes for
-- short-PIN players, and only the new client has the "pick a new PIN" screen).
--
-- Invariants:
--   P1. Any PIN that is SET (create, legacy claim, admin reset, player change) is 6-12 digits.
--   P2. Sign-in accepts 4-12 digits, so existing 4-digit PINs keep working.
--   P3. player_secrets.pin_short = the stored PIN is a legacy short one. Every PIN hash that existed
--       before 012 is marked short (the old rule allowed exactly 4 digits). Setting a PIN clears it.
--   P4. While pin_short, every player write fails with "Please choose a new PIN of 6 or more digits."
--       (checked in _player_from_token, which every token-taking RPC uses; signature unchanged).
--       Only player_change_pin, player_pin_status and player_sign_out skip the check.
--       The message never contains "sign in again", so clients don't drop the session.
--   P5. player_change_pin keeps the current session; failed-attempt counters are reset.
-- =====================================================================

-- P3 backfill runs once: the column starts NULL, existing rows with a hash become true,
-- then default false / not null. On a re-run there are no NULLs, so nothing changes.
alter table public.player_secrets add column if not exists pin_short boolean;
update public.player_secrets set pin_short = (pin_hash is not null) where pin_short is null;
alter table public.player_secrets alter column pin_short set default false;
alter table public.player_secrets alter column pin_short set not null;

create or replace function public._pin_ok(p text) returns boolean
language sql immutable as $$ select coalesce(p ~ '^[0-9]{6,12}$', false) $$;

-- Session lookup without the P4 check (for the RPCs that must work with a short PIN).
create or replace function public._player_from_token_any(p_token uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select player_id into v from player_sessions where token = p_token;
  if v is null then raise exception 'Please sign in again.'; end if;
  return v;
end;
$$;
revoke all on function public._player_from_token_any(uuid) from public, anon, authenticated;

-- P4: same signature as 005, so every caller picks this up.
create or replace function public._player_from_token(p_token uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  v := public._player_from_token_any(p_token);
  if exists (select 1 from player_secrets where player_id = v and pin_short) then
    raise exception 'Please choose a new PIN of 6 or more digits.';
  end if;
  return v;
end;
$$;

create or replace function public.player_enter(p_nickname text, p_pin text, p_create boolean default false)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_nick   text := public._clean_nickname(p_nickname);
  v_id     uuid;
  v_hash   text;
  v_fails  int;
  v_lock   timestamptz;
  v_short  boolean;
  v_status text;
  v_token  uuid;
begin
  if char_length(v_nick) < 1 or char_length(v_nick) > 40 then
    return json_build_object('ok', false, 'error', 'Nickname must be 1–40 characters.');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,12}$' then                              -- P2
    return json_build_object('ok', false, 'error', 'PIN must be 6–12 digits.');
  end if;

  select p.id, s.pin_hash, coalesce(s.failed_attempts, 0), s.locked_until, coalesce(s.pin_short, false)
    into v_id, v_hash, v_fails, v_lock, v_short
  from players p left join player_secrets s on s.player_id = p.id
  where lower(btrim(p.nickname)) = lower(v_nick)
  for update of p;

  if v_id is null then
    if not coalesce(p_create, false) then
      return json_build_object('ok', false, 'status', 'new', 'nickname', v_nick);
    end if;
    if not public._pin_ok(p_pin) then                                            -- P1
      return json_build_object('ok', false, 'error', 'New PINs must be 6–12 digits.');
    end if;
    insert into players (id, nickname) values (gen_random_uuid(), v_nick) returning id into v_id;
    insert into player_secrets (player_id, pin_hash, pin_short) values (v_id, crypt(p_pin, gen_salt('bf', 8)), false);
    v_short := false;
    v_status := 'created';
  elsif v_lock is not null and v_lock > now() then
    return json_build_object('ok', false, 'error', 'Too many wrong PINs for that nickname. Try again in a few minutes.');
  elsif v_hash is null then                                                     -- A5 legacy claim
    if not public._pin_ok(p_pin) then                                            -- P1
      return json_build_object('ok', false, 'error', 'New PINs must be 6–12 digits.');
    end if;
    insert into player_secrets (player_id, pin_hash, pin_short) values (v_id, crypt(p_pin, gen_salt('bf', 8)), false)
    on conflict (player_id) do update set pin_hash = excluded.pin_hash, pin_short = false, failed_attempts = 0, locked_until = null;
    v_short := false;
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
    'nickname', (select nickname from players where id = v_id), 'pin_upgrade', v_short);
end;
$$;
grant execute on function public.player_enter(text, text, boolean) to anon, authenticated;

-- Does this session's player still need to pick a 6+ digit PIN? (works with a short PIN)
create or replace function public.player_pin_status(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v uuid := public._player_from_token_any(p_token);
begin
  return json_build_object('ok', true, 'pin_upgrade',
    coalesce((select pin_short from player_secrets where player_id = v), false));
end;
$$;
grant execute on function public.player_pin_status(uuid) to anon, authenticated;

-- P1/P5: player sets a new PIN from a signed-in session.
create or replace function public.player_change_pin(p_token uuid, p_new_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := public._player_from_token_any(p_token);
begin
  if not public._pin_ok(p_new_pin) then
    return json_build_object('ok', false, 'error', 'PIN must be 6–12 digits.');
  end if;
  insert into player_secrets (player_id, pin_hash, pin_short) values (v, crypt(p_new_pin, gen_salt('bf', 8)), false)
  on conflict (player_id) do update set pin_hash = excluded.pin_hash, pin_short = false, failed_attempts = 0, locked_until = null;
  return json_build_object('ok', true);
end;
$$;
grant execute on function public.player_change_pin(uuid, text) to anon, authenticated;

create or replace function public.admin_set_pin(p_player_id uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if not public._pin_ok(p_pin) then raise exception 'PIN must be 6–12 digits.'; end if;   -- P1
  insert into player_secrets (player_id, pin_hash, pin_short) values (p_player_id, crypt(p_pin, gen_salt('bf', 8)), false)
  on conflict (player_id) do update set pin_hash = excluded.pin_hash, pin_short = false, failed_attempts = 0, locked_until = null;
  delete from player_sessions where player_id = p_player_id;   -- signs out anyone using the old PIN
end;
$$;
