-- =====================================================================
-- 013: every bingo square takes an OPTIONAL photo, posted dumpling, pin and note;
--      "needs dumpling" is retired; admins paste the whole challenge list at once.
-- Non-destructive and re-runnable: functions + one view are replaced; no table
-- changes, no rows deleted. bingo_challenges.requires_dumpling stays but is ignored.
-- Requires 009 + 011 (and runs after 012_pin_min6; independent of it).
--
-- Invariants:
--   A1. bingo_mark(token, position, photo, note, lat, lng, location, blur, entry DEFAULT null) marks ANY
--       square (requires_dumpling is ignored). All attachments optional. An attached dumpling must be one
--       of the caller's own COUNTED dumplings (counted_entries) at the time it is attached.
--   A2. A square counts while not retracted, not denied, board not denied (bingo_counted).
--       Its attached dumpling's status no longer matters: denying a square never touches its dumpling
--       (011 D4) and denying a dumpling never un-completes a square. Hosts deny the square itself.
--   A3. bingo_edit_square(token, position, photo, note, blur, entry DEFAULT null) sets photo/note/blur/dumpling
--       EXACTLY (null clears) and never changes completed_at. Keeping the current dumpling is always
--       allowed (even if it was denied since); a different one must be own + counted.
--   A4. admin_replace_challenges(lines text[]): admins only (is_admin()). Atomic. Each line is trimmed,
--       must be 1..300 chars; needs 16..500 lines. Line i -> challenge #i text, active = true (inserted if
--       new). Challenges numbered past the last line become inactive (never deleted). Locked boards keep
--       their numbers and show the new text live (as with single edits).
--   011 D3 (edits carry dumplings over via replaces_entry_id) is unchanged.
-- =====================================================================

-- A2: same columns as 005, the dumpling condition removed. bingo_standings reads this view.
create or replace view public.bingo_counted with (security_invoker = true) as
select c.board_id, c.position, c.completed_at
from public.bingo_completions c
join public.bingo_boards b on b.id = c.board_id
where not c.retracted and not c.excluded and not b.excluded;

-- Own + counted, or raise. Null passes (no dumpling).
create or replace function public._assert_my_counted_entry(p_entry uuid, p_player uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_entry is not null and not exists (select 1 from counted_entries where id = p_entry and player_id = p_player) then
    raise exception 'Pick one of your own posted dumplings that still counts.';
  end if;
end;
$$;

-- A1: one bingo_mark for every square. Old 8-argument calls (named args) resolve here via the default.
drop function if exists public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean);
create or replace function public.bingo_mark(
  p_token uuid, p_position integer, p_photo_path text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null,
  p_photo_blur boolean default false, p_entry_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_photo  text := nullif(btrim(p_photo_path), '');
begin
  if (p_lat is null) <> (p_lng is null) then raise exception 'Location needs both latitude and longitude.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  perform _assert_my_counted_entry(p_entry_id, v_player);
  return _bingo_complete(v_player, p_position, p_entry_id, v_photo, nullif(btrim(p_note), ''), p_lat, p_lng, p_location, p_photo_blur);
end;
$$;

-- Kept for pages loaded before this migration: now just "mark with this dumpling", any square.
create or replace function public.bingo_mark_dumpling(p_token uuid, p_position integer, p_entry_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  if p_entry_id is null then raise exception 'Pick one of your own posted dumplings that still counts.'; end if;
  perform _assert_my_counted_entry(p_entry_id, v_player);
  return _bingo_complete(v_player, p_position, p_entry_id, null, null, null, null, null, false);
end;
$$;

-- A3
drop function if exists public.bingo_edit_square(uuid, integer, text, text, boolean);
create or replace function public.bingo_edit_square(
  p_token uuid, p_position integer, p_photo_path text, p_note text, p_photo_blur boolean default false,
  p_entry_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_photo  text := nullif(btrim(p_photo_path), '');
  v_row    bingo_completions%rowtype;
begin
  select c.* into v_row
  from bingo_completions c join bingo_boards b on b.id = c.board_id
  where b.player_id = v_player and c.position = p_position
  for update of c;
  if not found or v_row.retracted then raise exception 'That square isn''t marked.'; end if;
  if v_row.excluded then raise exception 'The hosts denied that square: re-mark it on your Bingo board instead.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  if p_entry_id is distinct from v_row.dumpling_entry_id then
    perform _assert_my_counted_entry(p_entry_id, v_player);
  end if;
  update bingo_completions
     set photo_path = v_photo,
         photo_blur = coalesce(p_photo_blur, false) and v_photo is not null,
         note = nullif(btrim(p_note), ''),
         dumpling_entry_id = p_entry_id
   where id = v_row.id;
  return v_row.id;
end;
$$;

-- A4
create or replace function public.admin_replace_challenges(p_lines text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_n     int := coalesce(cardinality(p_lines), 0);
  v_i     int;
  v_text  text;
  v_added int := 0;
  v_upd   int := 0;
  v_off   int;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if v_n < 16 or v_n > 500 then raise exception 'Paste 16 to 500 challenges (one per line), got %.', v_n; end if;
  for v_i in 1 .. v_n loop
    v_text := btrim(p_lines[v_i]);
    if v_text is null or char_length(v_text) < 1 or char_length(v_text) > 300 then
      raise exception 'Line % must be 1 to 300 characters.', v_i;
    end if;
  end loop;
  for v_i in 1 .. v_n loop
    v_text := btrim(p_lines[v_i]);
    if exists (select 1 from bingo_challenges where number = v_i) then
      update bingo_challenges set text = v_text, active = true where number = v_i;
      v_upd := v_upd + 1;
    else
      insert into bingo_challenges (number, text, active) values (v_i, v_text, true);
      v_added := v_added + 1;
    end if;
  end loop;
  update bingo_challenges set active = false where number > v_n and active;
  get diagnostics v_off = row_count;
  return jsonb_build_object('updated', v_upd, 'added', v_added, 'deactivated', v_off);
end;
$$;

revoke all on function public._assert_my_counted_entry(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean, uuid) from public;
grant execute on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean, uuid) to anon, authenticated;
revoke all on function public.bingo_mark_dumpling(uuid, integer, uuid) from public;
grant execute on function public.bingo_mark_dumpling(uuid, integer, uuid) to anon, authenticated;
revoke all on function public.bingo_edit_square(uuid, integer, text, text, boolean, uuid) from public;
grant execute on function public.bingo_edit_square(uuid, integer, text, text, boolean, uuid) to anon, authenticated;
revoke all on function public.admin_replace_challenges(text[]) from public, anon;
grant execute on function public.admin_replace_challenges(text[]) to authenticated;
