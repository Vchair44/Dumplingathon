-- =====================================================================
-- 010: SCORING. At most 3 dumplings per restaurant count toward a player's score.
-- Non-destructive and re-runnable: only creates/replaces a function and views.
-- Nothing is stored, so denials/approvals/edits recompute scores both ways.
--
-- Invariants:
--   S1. score(player, restaurant) = min(3, counted dumplings that player ate there, all visits).
--       "Same restaurant" = same restaurant_key: lower-cased, trimmed, inner whitespace collapsed.
--       ("Din  Tai Fung " = "din tai fung"; spelling variants are different restaurants.)
--   S2. Within one restaurant a player's visits take the 3 slots oldest-first:
--       visit scored = min(3, eaten up to and including it) - min(3, eaten before it).
--       So the visits' scored values add up to exactly S1's score.
--   S3. Only counted rows score (counted_entries: not denied, not replaced, visit not denied).
--       A denied visit has no visit_scores row; later visits move up into its slots.
--   S4. leaderboard.score = sum of the player's visit_scores.scored (0 if none).
--       Everything that ranks players (leaderboard, rank bar, stomach titles, header) uses it.
-- =====================================================================

create or replace function public.restaurant_key(t text) returns text
language sql immutable as $$
  select lower(regexp_replace(btrim(t), '\s+', ' ', 'g'))
$$;

-- One row per counted visit: eaten (counted dumplings) and scored (its share of the 3 slots).
create or replace view public.visit_scores with (security_invoker = true) as
with per_visit as (
  select c.visit_id, c.player_id, public.restaurant_key(v.restaurant_name) as restaurant_key,
         v.created_at, sum(c.count)::int as eaten
  from public.counted_entries c
  join public.restaurant_visits v on v.id = c.visit_id
  group by c.visit_id, c.player_id, v.restaurant_name, v.created_at
), running as (
  select *, sum(eaten) over (partition by player_id, restaurant_key
                             order by created_at, visit_id
                             rows between unbounded preceding and current row) as upto
  from per_visit
)
select visit_id, player_id, restaurant_key, eaten,
       (least(upto, 3) - least(upto - eaten, 3))::int as scored
from running;
grant select on public.visit_scores to anon, authenticated;

-- Same columns as 005, plus `score` appended at the end (create or replace may only append).
create or replace view public.leaderboard with (security_invoker = true) as
select p.id as player_id, p.nickname,
       coalesce(sum(c.count), 0)::int  as total_dumplings,
       count(distinct c.name_key)::int as unique_dumplings,
       count(distinct c.visit_id)::int as visits,
       max(c.created_at)               as last_counted_at,
       coalesce((select sum(s.scored) from public.visit_scores s where s.player_id = p.id), 0)::int as score
from public.players p
left join public.counted_entries c on c.player_id = p.id
group by p.id, p.nickname;
grant select on public.leaderboard to anon, authenticated;
