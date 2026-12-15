-- =====================================================================
-- 015: comments and emoji reactions on feed posts (dumpling visits and bingo completions).
-- Non-destructive and re-runnable: two new tables, triggers, policies and RPCs. Nothing existing changes.
-- Requires 009 (clean_text helpers) and 012 (_player_from_token with the PIN check).
--
-- Invariants:
--   C1. A comment / reaction targets exactly ONE post: a restaurant_visits row OR a bingo_completions
--       row (CHECK). The target must exist; a bingo target must not be retracted.
--   C2. Comments: plain text, trimmed, 1..300 chars, family-friendly check (clean_text trigger).
--       Signed-in players only (p_token); the server derives the author. Any post, own or not, denied or not.
--   C3. Never deleted: the author "deletes" by setting `deleted` (comment_delete; only their own);
--       hosts deny by flipping `excluded` (admins may update `excluded` only, like posts).
--       Clients read: not deleted AND (not excluded OR is_admin()) (RLS). So players never see deleted
--       or denied comments; admins see denied ones (shown crossed out) and can approve them again.
--   C4. Reactions: one row per (player, post, emoji key); react_toggle flips `active` and returns the new
--       state. Keys: heart, yum, fire, dumpling, lol (the client maps them to ❤️ 😋 🔥 🥟 😂).
--       Clients read active rows only.
--   C5. Like every player write, comment_add / comment_delete / react_toggle are blocked while the game
--       is not live (freeze guard; admins exempt).
-- =====================================================================

create table if not exists public.post_comments (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references public.players(id),
  visit_id      uuid references public.restaurant_visits(id),
  completion_id uuid references public.bingo_completions(id),
  body          text not null check (char_length(body) between 1 and 300),
  deleted       boolean not null default false,
  excluded      boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint comment_one_target check ((visit_id is null) <> (completion_id is null))
);
create index if not exists post_comments_visit on public.post_comments (visit_id, created_at) where visit_id is not null;
create index if not exists post_comments_completion on public.post_comments (completion_id, created_at) where completion_id is not null;

create table if not exists public.post_reactions (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references public.players(id),
  visit_id      uuid references public.restaurant_visits(id),
  completion_id uuid references public.bingo_completions(id),
  emoji         text not null check (emoji in ('heart', 'yum', 'fire', 'dumpling', 'lol')),
  active        boolean not null default true,
  updated_at    timestamptz not null default now(),
  constraint reaction_one_target check ((visit_id is null) <> (completion_id is null))
);
create unique index if not exists one_reaction_visit on public.post_reactions (player_id, visit_id, emoji) where visit_id is not null;
create unique index if not exists one_reaction_completion on public.post_reactions (player_id, completion_id, emoji) where completion_id is not null;

-- C2
create or replace function public._clean_comments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.body is distinct from old.body then perform _assert_clean(new.body, 'Comment'); end if;
  return new;
end;
$$;
drop trigger if exists clean_text on public.post_comments;
create trigger clean_text before insert or update on public.post_comments
  for each row execute function public._clean_comments();

-- C5
drop trigger if exists freeze_guard on public.post_comments;
create trigger freeze_guard before insert or update on public.post_comments
  for each row execute function public._assert_game_live();
drop trigger if exists freeze_guard on public.post_reactions;
create trigger freeze_guard before insert or update on public.post_reactions
  for each row execute function public._assert_game_live();

-- C1 (internal)
create or replace function public._assert_post(p_visit uuid, p_completion uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (p_visit is null) = (p_completion is null) then raise exception 'Pick one post.'; end if;
  if p_visit is not null and not exists (select 1 from restaurant_visits where id = p_visit) then
    raise exception 'That post doesn''t exist.';
  end if;
  if p_completion is not null and not exists (select 1 from bingo_completions where id = p_completion and not retracted) then
    raise exception 'That post doesn''t exist.';
  end if;
end;
$$;

create or replace function public.comment_add(p_token uuid, p_visit_id uuid, p_completion_id uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_body   text := btrim(coalesce(p_body, ''));
  v_id     uuid;
begin
  perform _assert_post(p_visit_id, p_completion_id);
  if char_length(v_body) < 1 then raise exception 'Write something first.'; end if;
  if char_length(v_body) > 300 then raise exception 'Comments are 300 characters max.'; end if;
  insert into post_comments (player_id, visit_id, completion_id, body)
  values (v_player, p_visit_id, p_completion_id, v_body) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.comment_delete(p_token uuid, p_comment_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_player uuid := public._player_from_token(p_token);
begin
  update post_comments set deleted = true where id = p_comment_id and player_id = v_player and not deleted;
  if not found then raise exception 'You can only delete your own comments.'; end if;
end;
$$;

create or replace function public.react_toggle(p_token uuid, p_visit_id uuid, p_completion_id uuid, p_emoji text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public._player_from_token(p_token);
  v_row    post_reactions%rowtype;
begin
  perform _assert_post(p_visit_id, p_completion_id);
  if p_emoji is null or p_emoji not in ('heart', 'yum', 'fire', 'dumpling', 'lol') then raise exception 'Unknown reaction.'; end if;
  select * into v_row from post_reactions
   where player_id = v_player and emoji = p_emoji
     and visit_id is not distinct from p_visit_id and completion_id is not distinct from p_completion_id
   for update;
  if not found then
    insert into post_reactions (player_id, visit_id, completion_id, emoji)
    values (v_player, p_visit_id, p_completion_id, p_emoji)
    on conflict do nothing;   -- a double tap racing itself: the first insert wins
    return true;
  end if;
  update post_reactions set active = not active, updated_at = now() where id = v_row.id returning * into v_row;
  return v_row.active;
end;
$$;

-- C3 / C4 permissions
alter table public.post_comments  enable row level security;
alter table public.post_reactions enable row level security;
revoke all on public.post_comments, public.post_reactions from anon, authenticated;
grant select on public.post_comments, public.post_reactions to anon, authenticated;
grant update (excluded) on public.post_comments to authenticated;
drop policy if exists "read visible" on public.post_comments;
create policy "read visible" on public.post_comments for select to anon, authenticated
  using (not deleted and (not excluded or public.is_admin()));
drop policy if exists "admins toggle excluded" on public.post_comments;
create policy "admins toggle excluded" on public.post_comments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "read active" on public.post_reactions;
create policy "read active" on public.post_reactions for select to anon, authenticated using (active);

revoke all on function public._assert_post(uuid, uuid) from public, anon, authenticated;
revoke all on function public._clean_comments() from public, anon, authenticated;
revoke all on function public.comment_add(uuid, uuid, uuid, text) from public;
grant execute on function public.comment_add(uuid, uuid, uuid, text) to anon, authenticated;
revoke all on function public.comment_delete(uuid, uuid) from public;
grant execute on function public.comment_delete(uuid, uuid) to anon, authenticated;
revoke all on function public.react_toggle(uuid, uuid, uuid, text) from public;
grant execute on function public.react_toggle(uuid, uuid, uuid, text) to anon, authenticated;

-- Realtime: feeds refetch on any change.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['post_comments', 'post_reactions'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
