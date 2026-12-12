# Update: scoring (max 3 per restaurant) + level-up in the header

## What changes
- **Score** = dumplings eaten, but at most **3 per restaurant per player**, over the whole game.
  Restaurants match by name ignoring capitals/extra spaces ("Din  Tai Fung" = "din tai fung"; typos are different places).
  Visits fill the 3 slots oldest first: Kirin visit 1 (ate 2) scores 2, Kirin visit 2 (ate 5) scores 1.
- **Leaderboard:** one **Score** column, ranked by score. The Eaten/Unique columns and the Most eaten/Most unique switch are gone.
- **Ranks:** rank bars and stomach-capacity titles use score; the scale is max(30, the leader's score).
- **Header:** chip shows `👤 Name · Title` and "N to level up" (or "Max level"). The big total is everyone's combined score.
- **Posts** still show what was eaten, plus a chip: `+3 scored`, or `0 scored · already 3 here`. Denied posts get no chip.
- Denying a visit frees its slots for that player's later visits at the same restaurant; approving it restores the exact old numbers.
  Nothing is stored: it's all computed by views (`visit_scores`, `leaderboard.score`).

## Setup (order matters)
1. Test project first, then prod: run `supabase/migrations/010_scoring.sql` in the SQL Editor
   (`iconv -f utf-8 -t utf-16le supabase/migrations/010_scoring.sql | clip.exe`). Safe to run twice.
2. Then push the code. **The new code needs 010** (it reads `leaderboard.score` and `visit_scores`); before 010 runs, the
   leaderboard/feed shows "Couldn't load".
3. 010 does not depend on the fork's 009 (edit/blur/clean) and 009 doesn't touch these views, so they can run in either order.
4. Consider updating the Rules text on the Home tab (Admin → settings) to explain "max 3 per restaurant".

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | SQL Editor: `select nickname, total_dumplings, score from leaderboard order by score desc;` | score ≤ total_dumplings for everyone |
| 2 | Leaderboard tab, tap 🥟 Dumplings | One "Score" column, header lines up with numbers, no switch |
| 3 | Header while signed in | `👤 You · Title` and "N to level up" under it; fits at narrow widths |
| 4 | Post 5 dumplings at a new restaurant | Post shows "+3 scored"; your score goes up by 3 |
| 5 | Post again at the same restaurant ("  same NAME ") | Post shows "0 scored · already 3 here"; score unchanged |
| 6 | Admin: deny the first of those posts | The second post becomes "+3 scored"; score unchanged |
| 7 | Admin: approve it again | Back to +3 / 0 exactly |
| 8 | Header total | Equals the sum of everyone's scores |
