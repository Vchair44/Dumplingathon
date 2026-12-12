-- =====================================================================
-- 011: bingo "needs a dumpling" squares are completed by PICKING one of your
--      already-posted dumplings on the Bingo tab. Posts no longer complete squares.
-- Non-destructive and re-runnable: only create-or-replace of functions (same
-- signatures as 009) plus one new RPC. No table changes; existing links are kept.
-- Requires 009 (it builds on 009's _bingo_complete / _insert_entries signatures).
--
-- Invariants:
--   D1. bingo_mark_dumpling(token, position, entry) completes a requires_dumpling square
--       with one of the caller's OWN, COUNTED dumplings (counted_entries: entry not denied,
--       not replaced, its visit not denied). Any post time. The same dumpling may complete
--       several squares (no uniqueness). Non-dumpling squares are refused (use bingo_mark).
--   D1b. Re-picking a square whose old dumpling no longer counts starts it fresh
--       (completed_at = now()), like re-marking a denied square. Swapping between two
--       dumplings that both count keeps completed_at.
--   D2. submit_visit / edit_visit never complete squares: `bingo_position` in a dumpling is
--       ignored (older cached pages may still send it).
--   D3. Editing a post keeps its squares: a new dumpling row may say
--       replaces_entry_id = <old entry of THIS visit, replaced by this edit>; squares linked to
--       that old entry move to the new one (completed_at unchanged, photo/blur follow the
--       new row). Removed rows leave their squares linked to a replaced entry, so they stop
--       counting until the player picks another dumpling.
--   D4. Denying a square (bingo_completions.excluded) never changes its dumpling; denying the
--       dumpling still stops the square counting (bingo_counted, unchanged since 005).
--   bingo_mark keeps refusing requires_dumpling squares (only the message changes).
-- =====================================================================

-- D2 + D3: same signature as 009.
create or replace function public._insert_entries(p_visit uuid, p_player uuid, p_dumplings jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  d       jsonb;
  v_i     int := 0;
  v_photo text;
  v_blur  boolean;
  v_entry uuid;
  v_old   uuid;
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
    v_blur  := coalesce((d->>'photo_blur')::boolean, false) and v_photo is not null;
    perform _assert_photo(v_photo, p_player, format('Dumpling #%s', v_i));
    insert into dumpling_entries (visit_id, player_id, name, count, final_rating, notes, photo_path, photo_blur, extras)
    values (p_visit, p_player, btrim(d->>'name'), (d->>'count')::int, (d->>'final_rating')::smallint,
            nullif(btrim(d->>'notes'), ''), v_photo, v_blur, coalesce(d->'extras', '{}'::jsonb))
    returning id into v_entry;
    -- D3: carry squares over from the entry this row replaces (only within this visit's edit).
    v_old := case when d->>'replaces_entry_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (d->>'replaces_entry_id')::uuid end;
    if v_old is not null then
      update bingo_completions c
         set dumpling_entry_id = v_entry, photo_path = v_photo, photo_blur = v_blur
        from dumpling_entries o
       where o.id = v_old and o.visit_id = p_visit and o.player_id = p_player and o.replaced
         and c.dumpling_entry_id = v_old and c.player_id = p_player;
    end if;
    -- D2: d->>'bingo_position' is deliberately ignored.
  end loop;
end;
$$;

-- D1 / D1b
create or replace function public.bingo_mark_dumpling(p_token uuid, p_position integer, p_entry_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_needs  boolean;
  v_photo  text;
  v_blur   boolean;
  v_prev   bingo_completions%rowtype;
  v_fresh  boolean;
  v_id     uuid;
begin
  if p_position is null or p_position < 0 or p_position > 15 then
    raise exception 'Square must be 0..15, got %', p_position;
  end if;
  select c.requires_dumpling into v_needs
  from bingo_boards b join bingo_challenges c on c.number = b.numbers[p_position + 1]
  where b.player_id = v_player;
  if v_needs is null then raise exception 'Lock in a bingo board first (Bingo tab).'; end if;
  if not v_needs then raise exception 'This challenge doesn''t need a dumpling: mark it on your board.'; end if;

  select e.photo_path, e.photo_blur into v_photo, v_blur
  from public.counted_entries ce join dumpling_entries e on e.id = ce.id
  where ce.id = p_entry_id and ce.player_id = v_player;
  if not found then raise exception 'Pick one of your own posted dumplings that still counts.'; end if;

  -- D1b: a live square whose dumpling no longer counts is started fresh.
  select c.* into v_prev from bingo_completions c join bingo_boards b on b.id = c.board_id
  where b.player_id = v_player and c.position = p_position;
  v_fresh := found and not v_prev.retracted and not v_prev.excluded
             and not exists (select 1 from public.counted_entries ce where ce.id = v_prev.dumpling_entry_id);

  v_id := _bingo_complete(v_player, p_position, p_entry_id, v_photo, null, null, null, null, v_blur);
  update bingo_completions
     set dumpling_entry_id = p_entry_id, photo_path = v_photo, photo_blur = coalesce(v_blur, false),
         completed_at = case when v_fresh then now() else completed_at end
   where id = v_id;
  return v_id;
end;
$$;

-- Same signature/body as 009; only the message points at the new flow.
create or replace function public.bingo_mark(
  p_token uuid, p_position integer, p_photo_path text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null,
  p_photo_blur boolean default false)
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
    raise exception 'This challenge needs a dumpling: pick one of your posted dumplings for it (Bingo tab).';
  end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Location needs both latitude and longitude.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  return _bingo_complete(v_player, p_position, null, v_photo, nullif(btrim(p_note), ''), p_lat, p_lng, p_location, p_photo_blur);
end;
$$;

revoke all on function public._insert_entries(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.bingo_mark_dumpling(uuid, integer, uuid) from public;
grant execute on function public.bingo_mark_dumpling(uuid, integer, uuid) to anon, authenticated;
revoke all on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean) from public;
grant execute on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean) to anon, authenticated;
