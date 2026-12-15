-- =====================================================================
-- 014: after a BLACKOUT, a player can complete any of the other active challenges
--      ("extras", shown 1..N in number order). Data for the 👑 crown and the bingo tiebreak.
-- Non-destructive and re-runnable: one nullable column, one constraint, one partial unique
-- index, two views replaced (same columns + new ones appended), three new RPCs. No rows deleted.
-- Requires 013.
--
-- Invariants:
--   X1. An extra is a bingo_completions row with position NULL and challenge_number set; a board
--       square has position set and challenge_number NULL (exactly one of the two, CHECK).
--       At most one extra row per (board, challenge_number) (partial unique index); re-marking
--       a retracted/denied extra reuses the row (same as squares).
--   X2. bingo_counted (squares) ignores extras, so completed / bingos / first_bingo_at /
--       blackout_at / last_at in bingo_standings are exactly what they were before 014.
--   X3. bingo_standings gains `extras` (counted extras: not retracted, not denied, board not denied)
--       and `extras_last_at` (latest counted extra). Clients rank bingo: rows -> squares -> extras -> time.
--   X4. bingo_extra_mark / bingo_extra_edit need a CURRENT blackout (16 counted squares on a board
--       that isn't denied) and an active challenge that is NOT on the player's board. Losing the
--       blackout keeps existing extras (still shown and counted) but blocks new marks and edits.
--       bingo_extra_unmark (retract) always works. Attachments are optional, same rules as squares
--       (own photo, own counted dumpling, pin needs both coords).
--   X5. Everything else is inherited from bingo_completions: RLS read-all, admins flip `excluded`,
--       freeze guard (no writes while the game is not live), family-friendly note check, realtime,
--       011 D3 (editing a post carries attached dumplings over).
--   Crown (client): a player has the 👑 while their standing has blackout_at and the board isn't denied.
-- =====================================================================

alter table public.bingo_completions add column if not exists challenge_number smallint;
alter table public.bingo_completions alter column position drop not null;
alter table public.bingo_completions drop constraint if exists completion_square_or_extra;
alter table public.bingo_completions add constraint completion_square_or_extra
  check ((position is null) <> (challenge_number is null));
create unique index if not exists one_extra_per_challenge
  on public.bingo_completions (board_id, challenge_number) where challenge_number is not null;

-- X2: squares only.
create or replace view public.bingo_counted with (security_invoker = true) as
select c.board_id, c.position, c.completed_at
from public.bingo_completions c
join public.bingo_boards b on b.id = c.board_id
where not c.retracted and not c.excluded and not b.excluded and c.position is not null;

-- X3: the 005 definition, unchanged, with two columns appended.
create or replace view public.bingo_standings with (security_invoker = true) as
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
),
extras as (
  select c.board_id, count(*)::int as extras, max(c.completed_at) as extras_last_at
  from public.bingo_completions c
  join public.bingo_boards b on b.id = c.board_id
  where c.challenge_number is not null and not c.retracted and not c.excluded and not b.excluded
  group by c.board_id
)
select b.id as board_id, b.player_id, p.nickname, b.numbers, b.excluded,
       coalesce(s.completed, 0) as completed, coalesce(pb.bingos, 0) as bingos, pb.first_bingo_at,
       case when s.completed = 16 then s.last_at end as blackout_at, s.last_at,
       coalesce(x.extras, 0) as extras, x.extras_last_at
from public.bingo_boards b
join public.players p on p.id = b.player_id
left join per_board pb on pb.board_id = b.id
left join squares s    on s.board_id = b.id
left join extras x     on x.board_id = b.id;

grant select on public.bingo_counted, public.bingo_standings to anon, authenticated;

-- X4 helpers (not callable by clients).
create or replace function public._extra_target(p_player uuid, p_number integer, p_for text)
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_board bingo_boards%rowtype;
begin
  select * into v_board from bingo_boards where player_id = p_player;
  if not found then raise exception 'Lock in a bingo board first (Bingo tab).'; end if;
  if v_board.excluded or (select count(*) from bingo_counted where board_id = v_board.id) < 16 then
    raise exception 'Bonus challenges unlock with a blackout (all 16 squares). You can % them again once you have one.', p_for;
  end if;
  if p_number is null or not exists (select 1 from bingo_challenges where number = p_number and active) then
    raise exception 'There is no challenge #%.', p_number;
  end if;
  if p_number = any (v_board.numbers) then
    raise exception 'Challenge #% is on your board: mark it there.', p_number;
  end if;
  return v_board.id;
end;
$$;

create or replace function public.bingo_extra_mark(
  p_token uuid, p_number integer, p_photo_path text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null,
  p_photo_blur boolean default false, p_entry_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_photo  text := nullif(btrim(p_photo_path), '');
  v_note   text := nullif(btrim(p_note), '');
  v_loc    text := nullif(btrim(p_location), '');
  v_blur   boolean := coalesce(p_photo_blur, false) and nullif(btrim(p_photo_path), '') is not null;
  v_board  uuid;
  v_row    bingo_completions%rowtype;
begin
  if (p_lat is null) <> (p_lng is null) then raise exception 'Location needs both latitude and longitude.'; end if;
  v_board := _extra_target(v_player, p_number, 'add');
  perform _assert_photo(v_photo, v_player, 'Bingo');
  perform _assert_my_counted_entry(p_entry_id, v_player);

  select * into v_row from bingo_completions where board_id = v_board and challenge_number = p_number for update;
  if not found then
    insert into bingo_completions (board_id, player_id, position, challenge_number, photo_path, photo_blur, note, dumpling_entry_id, lat, lng, location_text)
    values (v_board, v_player, null, p_number, v_photo, v_blur, v_note, p_entry_id, p_lat, p_lng, v_loc)
    returning * into v_row;
  elsif v_row.retracted or v_row.excluded then
    update bingo_completions
       set retracted = false, excluded = false, completed_at = now(),
           photo_path = v_photo, photo_blur = v_blur, note = v_note, dumpling_entry_id = p_entry_id,
           lat = p_lat, lng = p_lng, location_text = v_loc
     where id = v_row.id returning * into v_row;
  else
    raise exception 'You already completed challenge #%. Edit it instead.', p_number;
  end if;
  return v_row.id;
end;
$$;

-- Sets photo / note / blur / dumpling EXACTLY (null clears); never changes completed_at (as 013 A3).
create or replace function public.bingo_extra_edit(
  p_token uuid, p_number integer, p_photo_path text, p_note text, p_photo_blur boolean default false,
  p_entry_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_photo  text := nullif(btrim(p_photo_path), '');
  v_board  uuid;
  v_row    bingo_completions%rowtype;
begin
  v_board := _extra_target(v_player, p_number, 'edit');
  select * into v_row from bingo_completions where board_id = v_board and challenge_number = p_number for update;
  if not found or v_row.retracted then raise exception 'You haven''t completed challenge #%.', p_number; end if;
  if v_row.excluded then raise exception 'The hosts denied that one: complete it again from the Bingo tab instead.'; end if;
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

create or replace function public.bingo_extra_unmark(p_token uuid, p_number integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  update bingo_completions c set retracted = true
  from bingo_boards b
  where b.id = c.board_id and b.player_id = v_player and c.challenge_number = p_number;
end;
$$;

revoke all on function public._extra_target(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.bingo_extra_mark(uuid, integer, text, text, double precision, double precision, text, boolean, uuid) from public;
grant execute on function public.bingo_extra_mark(uuid, integer, text, text, double precision, double precision, text, boolean, uuid) to anon, authenticated;
revoke all on function public.bingo_extra_edit(uuid, integer, text, text, boolean, uuid) from public;
grant execute on function public.bingo_extra_edit(uuid, integer, text, text, boolean, uuid) to anon, authenticated;
revoke all on function public.bingo_extra_unmark(uuid, integer) from public;
grant execute on function public.bingo_extra_unmark(uuid, integer) to anon, authenticated;
