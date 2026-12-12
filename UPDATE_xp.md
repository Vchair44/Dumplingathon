# Update: Dumpling XP (levels) vs Score

## What changed
- **Dumpling XP** = every dumpling you've eaten (not denied), with **no** per-restaurant cap. XP drives:
  - the rank bar on posts (🥟 number)
  - the Stomach capacity title
  - the header chip ("N XP to level up")
  - the person card ("27 XP · Kirby · Score 11")
- **Score** is unchanged: scored dumplings, at most 3 per restaurant. It ranks the leaderboard.
- **Header total** ("Dumplings destroyed") is unchanged: the sum of everyone's **score**.
- Title scale: max(30, the top player's **XP**), so titles shift as the top eater eats more.

## Invariants
- **X1** XP = `leaderboard.total_dumplings` (counted entries only: not denied, not replaced, visit not denied).
- **X2** Title scale = max(30, highest XP). Score (010 S1–S4) and the header total (T1 = sum of scores) are unchanged.
- **Debug** (`?debug=1`): `scores.load` now also logs `totalXp`.

## Setup
No migration (it reads the existing `leaderboard.total_dumplings`). Just push.

## Checks (real phone, prod)
| # | Check | Pass if |
|---|---|---|
| 1 | Leaderboard | Still ranked by score. Someone with 10 dumplings at one restaurant shows 3 |
| 2 | XP | That same player's rank bar shows 🥟10, and their person card says "10 XP · … · Score 3" |
| 3 | Header chip | Says "N XP to level up"; the title matches the rank bar title |
| 4 | Header total | Equals the sum of the leaderboard scores |
| 5 | Deny | Denying a post lowers both XP and score; un-denying restores both |
