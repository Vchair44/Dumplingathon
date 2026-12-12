-- =====================================================================
-- 009: edit your own posts · photo blur · family-friendly text filter
--
-- E. Edit own posts
--   E1. edit_visit no longer requires a denial: the owner can edit any of their visits
--       (same mechanics as resubmit: old entries are marked `replaced`, never deleted;
--       new ones inserted; edited_at set). A bingo square linked to an edited dumpling
--       keeps its completed_at (the _bingo_complete "already done" branch only relinks).
--   E2. bingo_edit_square(token, position, photo, note, blur) sets a completed square's
--       photo/note/blur EXACTLY (so they can be cleared), never its completed_at.
--       Not for squares completed by a dumpling (edit that post instead), not for
--       retracted or denied squares (re-mark those with bingo_mark).
--   Both are still player writes: the freeze triggers (S3) block them outside the window.
--
-- B. Photo blur
--   B1. restaurant_visits, dumpling_entries, bingo_completions get photo_blur (default false).
--       The client shows blurred photos behind "tap to view". It is a courtesy for a
--       family audience, not access control (the image itself is still public).
--   B2. photo_blur is only meaningful with a photo: it is stored false when photo_path is null.
--   B3. bingo_mark gains p_photo_blur DEFAULT false. The old 7-argument signature is dropped,
--       and a 7-argument call still resolves to the new function (the extra parameter has a
--       default), so old and new clients both work: no push/migration ordering needed.
--
-- C. Family-friendly text ("clean")
--   C1. Triggers on players, restaurant_visits, dumpling_entries and bingo_completions reject
--       inserts/updates whose player-written text contains a banned word. On UPDATE only
--       columns that actually changed are checked, so hosts can still deny/undeny old rows.
--   C2. Matching (_profanity_hit): lower-case, common leetspeak folded (0→o 1→i 3→e 4→a
--       5→s 7→t @→a $→s !→i), punctuation → spaces, spaced-out single letters re-joined
--       ("f u c k", "f.u.c.k"), each letter may repeat ("fuuuck"), and middle letters may be
--       masked with * ("f*ck", "sh*t").
--       kind 'word'   = whole word only   ("ass" blocks "ass", not "class"/"assorted")
--       kind 'prefix' = word starting with ("fuck" blocks "fucking", "fucker")
--   C3. The list lives in public.banned_words (no client access). Add or remove words in the
--       SQL editor; re-running this migration never removes words you added.
--   C4. The error names the word and the field, so a player can fix it:
--       Please keep it family friendly: "…" isn't allowed (Notes).
--
-- Non-destructive and safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- B1/B2: photo_blur columns
-- ---------------------------------------------------------------------
alter table public.restaurant_visits add column if not exists photo_blur boolean not null default false;
alter table public.dumpling_entries  add column if not exists photo_blur boolean not null default false;
alter table public.bingo_completions add column if not exists photo_blur boolean not null default false;

-- ---------------------------------------------------------------------
-- C3: banned words
-- ---------------------------------------------------------------------
create table if not exists public.banned_words (
  word text primary key check (word ~ '^[a-z]+$'),
  kind text not null default 'word' check (kind in ('word', 'prefix'))
);
alter table public.banned_words enable row level security;   -- no policies: invisible to the app
revoke all on public.banned_words from anon, authenticated;

insert into public.banned_words (word, kind) values
  -- prefix: blocks the word and anything that starts with it
  ('fuck', 'prefix'), ('motherfuck', 'prefix'), ('cunt', 'prefix'), ('bitch', 'prefix'),
  ('bastard', 'prefix'), ('asshole', 'prefix'), ('dickhead', 'prefix'), ('shithead', 'prefix'),
  ('bullshit', 'prefix'), ('horseshit', 'prefix'), ('dipshit', 'prefix'), ('jackass', 'prefix'),
  ('dumbass', 'prefix'), ('smartass', 'prefix'), ('badass', 'prefix'), ('cocksuck', 'prefix'),
  ('whore', 'prefix'), ('slut', 'prefix'), ('twat', 'prefix'), ('wank', 'prefix'),
  ('porn', 'prefix'), ('dildo', 'prefix'), ('nigg', 'prefix'), ('faggot', 'prefix'),
  ('retard', 'prefix'), ('wetback', 'prefix'), ('tranny', 'prefix'), ('pissed', 'prefix'),
  ('goddamn', 'prefix'), ('bollock', 'prefix'), ('douchebag', 'prefix'),
  -- word: whole word only (so "class", "cocktail", "shiitake", "cumin", "rapeseed" are fine)
  ('shit', 'word'), ('shits', 'word'), ('shitty', 'word'), ('shitting', 'word'), ('shitted', 'word'),
  ('shite', 'word'), ('ass', 'word'), ('asses', 'word'), ('arse', 'word'), ('arses', 'word'),
  ('dick', 'word'), ('dicks', 'word'), ('cock', 'word'), ('cocks', 'word'), ('piss', 'word'),
  ('pissing', 'word'), ('tit', 'word'), ('tits', 'word'), ('titty', 'word'), ('titties', 'word'),
  ('boob', 'word'), ('boobs', 'word'), ('pussy', 'word'), ('pussies', 'word'), ('cum', 'word'),
  ('jizz', 'word'), ('fag', 'word'), ('fags', 'word'), ('spic', 'word'), ('chink', 'word'),
  ('kike', 'word'), ('rape', 'word'), ('raped', 'word'), ('rapist', 'word'), ('nude', 'word'),
  ('nudes', 'word'), ('milf', 'word'), ('horny', 'word'), ('wtf', 'word'), ('stfu', 'word'),
  ('damn', 'word'), ('damnit', 'word'), ('douche', 'word'), ('prick', 'word'), ('pricks', 'word')
on conflict (word) do nothing;

-- C2: normalise text for matching.
create or replace function public._profanity_norm(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(                                   -- re-join spaced-out single letters: "f u c k" -> "fuck"
           regexp_replace(
             translate(lower(coalesce(p, '')), '013457@$!', 'oieastasi'),
             '[^a-z0-9*]+', ' ', 'g'),                     -- punctuation/emoji -> space (keep * for masking)
           '\m([a-z0-9]) (?=[a-z0-9]\M)', '\1', 'g');
$$;

-- C2: first banned word found in p (or null).
create or replace function public._profanity_hit(p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text := ' ' || public._profanity_norm(p) || ' ';
  w record;
  pat text;
begin
  if t ~ '^\s*$' then return null; end if;
  for w in select word, kind from banned_words order by length(word) desc loop
    -- first letter literal; later letters may repeat or be masked with * ("f*ck", "sh**t");
    -- the last letter must be real so "****" alone never matches.
    pat := '\m' || left(w.word, 1) || '+'
        || regexp_replace(substr(w.word, 2, length(w.word) - 2), '(.)', '[\1*]+', 'g')
        || case when length(w.word) > 1 then right(w.word, 1) || '+' else '' end;
    if w.kind = 'word' then pat := pat || '\M'; end if;
    if t ~ pat then return w.word; end if;
  end loop;
  return null;
end;
$$;

-- C4: raise the player-facing error if p contains a banned word.
create or replace function public._assert_clean(p text, p_what text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_hit text := public._profanity_hit(p);
begin
  if v_hit is not null then
    raise exception 'Please keep it family friendly: "%" isn''t allowed (%).', v_hit, p_what;
  end if;
end;
$$;

-- All string values inside an extras jsonb, joined (ratings are numbers and are skipped).
create or replace function public._jsonb_strings(p jsonb) returns text
language sql immutable set search_path = public as $$
  select string_agg(value #>> '{}', ' ')
  from jsonb_each(coalesce(p, '{}'::jsonb))
  where jsonb_typeof(value) = 'string';
$$;

-- C1: one trigger function per table; on UPDATE only changed columns are checked.
create or replace function public._clean_players() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.nickname is distinct from old.nickname then
    perform _assert_clean(new.nickname, 'Nickname');
  end if;
  return new;
end;
$$;

create or replace function public._clean_visits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.restaurant_name is distinct from old.restaurant_name then perform _assert_clean(new.restaurant_name, 'Restaurant'); end if;
  if tg_op = 'INSERT' or new.location_text   is distinct from old.location_text   then perform _assert_clean(new.location_text, 'Location'); end if;
  if tg_op = 'INSERT' or new.notes           is distinct from old.notes           then perform _assert_clean(new.notes, 'Notes'); end if;
  if tg_op = 'INSERT' or new.extras          is distinct from old.extras          then perform _assert_clean(_jsonb_strings(new.extras), 'Restaurant details'); end if;
  if new.photo_path is null then new.photo_blur := false; end if;   -- B2
  return new;
end;
$$;

create or replace function public._clean_entries() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.name   is distinct from old.name   then perform _assert_clean(new.name, 'Dumpling kind'); end if;
  if tg_op = 'INSERT' or new.notes  is distinct from old.notes  then perform _assert_clean(new.notes, 'Dumpling notes'); end if;
  if tg_op = 'INSERT' or new.extras is distinct from old.extras then perform _assert_clean(_jsonb_strings(new.extras), 'Dumpling details'); end if;
  if new.photo_path is null then new.photo_blur := false; end if;   -- B2
  return new;
end;
$$;

create or replace function public._clean_completions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.note          is distinct from old.note          then perform _assert_clean(new.note, 'Bingo note'); end if;
  if tg_op = 'INSERT' or new.location_text is distinct from old.location_text then perform _assert_clean(new.location_text, 'Bingo location'); end if;
  if new.photo_path is null then new.photo_blur := false; end if;   -- B2
  return new;
end;
$$;

drop trigger if exists clean_text on public.players;
create trigger clean_text before insert or update on public.players
  for each row execute function public._clean_players();
drop trigger if exists clean_text on public.restaurant_visits;
create trigger clean_text before insert or update on public.restaurant_visits
  for each row execute function public._clean_visits();
drop trigger if exists clean_text on public.dumpling_entries;
create trigger clean_text before insert or update on public.dumpling_entries
  for each row execute function public._clean_entries();
drop trigger if exists clean_text on public.bingo_completions;
create trigger clean_text before insert or update on public.bingo_completions
  for each row execute function public._clean_completions();

-- ---------------------------------------------------------------------
-- B: blur through the write paths
-- ---------------------------------------------------------------------
drop function if exists public.bingo_mark(uuid, integer, text, text, double precision, double precision, text);
drop function if exists public._bingo_complete(uuid, integer, uuid, text, text, double precision, double precision, text);

create or replace function public._bingo_complete(
  p_player uuid, p_position integer, p_entry uuid, p_photo text, p_note text,
  p_lat double precision default null, p_lng double precision default null, p_location text default null,
  p_blur boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_board uuid;
  v_row   bingo_completions%rowtype;
  v_loc   text := nullif(btrim(p_location), '');
  v_blur  boolean := coalesce(p_blur, false) and p_photo is not null;
begin
  select id into v_board from bingo_boards where player_id = p_player;
  if v_board is null then raise exception 'Lock in a bingo board first (Bingo tab).'; end if;
  if p_position is null or p_position < 0 or p_position > 15 then
    raise exception 'Square must be 0..15, got %', p_position;
  end if;

  select * into v_row from bingo_completions where board_id = v_board and position = p_position for update;
  if not found then
    insert into bingo_completions (board_id, player_id, position, photo_path, photo_blur, note, dumpling_entry_id, lat, lng, location_text)
    values (v_board, p_player, p_position, p_photo, v_blur, p_note, p_entry, p_lat, p_lng, v_loc)
    returning * into v_row;
  elsif v_row.retracted or v_row.excluded then
    update bingo_completions
       set retracted = false, excluded = false, completed_at = now(),
           photo_path = p_photo, photo_blur = v_blur, note = p_note, dumpling_entry_id = p_entry,
           lat = p_lat, lng = p_lng, location_text = v_loc
     where id = v_row.id returning * into v_row;
  else
    -- Already done: keep completed_at (E1); a new photo brings its own blur choice.
    update bingo_completions
       set photo_path = coalesce(p_photo, photo_path),
           photo_blur = case when p_photo is not null then v_blur else photo_blur end,
           note = coalesce(p_note, note),
           dumpling_entry_id = coalesce(p_entry, dumpling_entry_id),
           lat = coalesce(p_lat, lat), lng = case when p_lat is null then lng else p_lng end,
           location_text = coalesce(v_loc, location_text)
     where id = v_row.id returning * into v_row;
  end if;
  return v_row.id;
end;
$$;

create or replace function public._insert_entries(p_visit uuid, p_player uuid, p_dumplings jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  d       jsonb;
  v_i     int := 0;
  v_photo text;
  v_blur  boolean;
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
    v_blur  := coalesce((d->>'photo_blur')::boolean, false) and v_photo is not null;
    perform _assert_photo(v_photo, p_player, format('Dumpling #%s', v_i));
    insert into dumpling_entries (visit_id, player_id, name, count, final_rating, notes, photo_path, photo_blur, extras)
    values (p_visit, p_player, btrim(d->>'name'), (d->>'count')::int, (d->>'final_rating')::smallint,
            nullif(btrim(d->>'notes'), ''), v_photo, v_blur, coalesce(d->'extras', '{}'::jsonb))
    returning id into v_entry;
    if nullif(d->>'bingo_position', '') is not null then
      perform _bingo_complete(p_player, (d->>'bingo_position')::int, v_entry, v_photo, null, null, null, null, v_blur);
    end if;
  end loop;
end;
$$;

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
    (client_submission_id, player_id, nickname, restaurant_name, location_text, lat, lng, notes, photo_path, photo_blur, extras)
  select p_client_submission_id, v_player, p.nickname,
         btrim(p_visit->>'restaurant_name'), nullif(btrim(p_visit->>'location_text'), ''),
         (p_visit->>'lat')::double precision, (p_visit->>'lng')::double precision,
         nullif(btrim(p_visit->>'notes'), ''), v_photo,
         coalesce((p_visit->>'photo_blur')::boolean, false) and v_photo is not null,
         coalesce(p_visit->'extras', '{}'::jsonb)
  from players p where p.id = v_player
  returning id into v_id;

  perform _insert_entries(v_id, v_player, p_dumplings);
  return v_id;
end;
$$;

-- E1: edit any of your own visits (denied or not).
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
    photo_blur      = coalesce((p_visit->>'photo_blur')::boolean, false) and v_photo is not null,
    extras          = coalesce(p_visit->'extras', '{}'::jsonb),
    excluded        = false,
    edited_at       = now()
  where id = v.id;

  update dumpling_entries set replaced = true where visit_id = v.id and not replaced;
  perform _insert_entries(v.id, v_player, p_dumplings);
  return v.id;
end;
$$;

-- B3: one bingo_mark, now with blur (7-argument calls from older pages still resolve here).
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
    raise exception 'This challenge is completed by posting a dumpling for it (Post tab).';
  end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Location needs both latitude and longitude.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  return _bingo_complete(v_player, p_position, null, v_photo, nullif(btrim(p_note), ''), p_lat, p_lng, p_location, p_photo_blur);
end;
$$;

-- E2: edit a completed square's photo / note / blur exactly. completed_at never changes.
create or replace function public.bingo_edit_square(
  p_token uuid, p_position integer, p_photo_path text, p_note text, p_photo_blur boolean default false)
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
  if v_row.dumpling_entry_id is not null then raise exception 'That square comes from a dumpling post: edit the post instead.'; end if;
  perform _assert_photo(v_photo, v_player, 'Bingo');
  update bingo_completions
     set photo_path = v_photo,
         photo_blur = coalesce(p_photo_blur, false) and v_photo is not null,
         note = nullif(btrim(p_note), '')
   where id = v_row.id;
  return v_row.id;
end;
$$;

-- ---------------------------------------------------------------------
-- Function permissions
-- ---------------------------------------------------------------------
revoke all on function public._profanity_norm(text) from public, anon, authenticated;
revoke all on function public._profanity_hit(text) from public, anon, authenticated;
revoke all on function public._assert_clean(text, text) from public, anon, authenticated;
revoke all on function public._jsonb_strings(jsonb) from public, anon, authenticated;
revoke all on function public._clean_players() from public, anon, authenticated;
revoke all on function public._clean_visits() from public, anon, authenticated;
revoke all on function public._clean_entries() from public, anon, authenticated;
revoke all on function public._clean_completions() from public, anon, authenticated;
revoke all on function public._bingo_complete(uuid, integer, uuid, text, text, double precision, double precision, text, boolean) from public, anon, authenticated;
revoke all on function public._insert_entries(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean) from public;
grant execute on function public.bingo_mark(uuid, integer, text, text, double precision, double precision, text, boolean) to anon, authenticated;
revoke all on function public.bingo_edit_square(uuid, integer, text, text, boolean) from public;
grant execute on function public.bingo_edit_square(uuid, integer, text, text, boolean) to anon, authenticated;
revoke all on function public.submit_visit(uuid, uuid, jsonb, jsonb) from public;
grant execute on function public.submit_visit(uuid, uuid, jsonb, jsonb) to anon, authenticated;
revoke all on function public.edit_visit(uuid, uuid, jsonb, jsonb) from public;
grant execute on function public.edit_visit(uuid, uuid, jsonb, jsonb) to anon, authenticated;
