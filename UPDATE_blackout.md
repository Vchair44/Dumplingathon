# Update: 👑 blackout bonus challenges + Completionist crown

## What changes
- **After a blackout** (all 16 squares counted, board not denied), the Bingo tab shows **👑 All challenges**:
  every active challenge in number order. Ones on your board show ⬛ and open that square. The rest are
  **bonus challenges**: tap one to complete it with the same optional photo / pin / posted dumpling / note.
  Done ones show ✓ (📷 with a photo); edit or unmark them from the same sheet.
- **Bonus challenges count only as a bingo tiebreak:** the Bingo board ranks rows → squares → bonus challenges → time
  (time = your latest counted square or bonus). Its Squares column shows `16+N` and the sub-line "+N bonus".
- **Crowns** (glowing) next to the name: a **silver 👑** for a blackout ("Blackout!"), and a **gold 👑** only once
  *every* challenge is done: the 16 on the board plus all the others as bonus challenges (all 64) ("Completionist much?").
  Shown on their feed posts, in the header chip (your own), on their player card/feed title, and on the **Bingo**
  leaderboard only (not the Score or Rank boards). Hover (laptop) or tap (phone) a crown for its text; tapping it
  doesn't open the chip/row it sits in.
- **Losing the blackout** (a host denies one of the 16 squares): the crown goes away; bonus challenges already done stay
  (shown and counted), but new ones and edits are locked until the blackout is back. Unmarking still works.
- Bonus completions appear in the feed as "👑 completed bonus challenge #N" and can be denied like any square.

## Setup (order matters)
1. Test project first, then prod: run `supabase/migrations/014_blackout_extras.sql`
   (`iconv -f utf-8 -t utf-16le supabase/migrations/014_blackout_extras.sql | clip.exe`). Safe to run twice. Needs 013.
2. Then push the code (it reads `bingo_standings.extras` and `bingo_completions.challenge_number`).
   Pages already open on phones keep working; their square counts stay right (bonus rows have no board position).

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | Player with 15/16 squares | No 👑 anywhere, no "All challenges" list |
| 2 | Mark the 16th square | "BLACKOUT!" banner; **silver** 👑 next to your name in the header ("Blackout!"); "👑 All challenges" list below the board |
| 3 | Scroll the list | 1, 2, 3 … in order; your 16 show ⬛ |
| 4 | Tap a non-board challenge, add a note, Mark complete | Row turns green ✓; stats show "+1 bonus"; feed post "👑 completed bonus challenge #N" |
| 5 | Leaderboard → 🎯 Bingo | 👑 before your name; Squares "16+1"; 🥟 Score board has no crowns |
| 6 | Tap the 👑 (phone) / hover it (laptop) | "Blackout!" bubble; the row/chip doesn't open |
| 6b | Complete every remaining challenge in the list | Crown turns **gold**; tap it: "Completionist much?" |
| 7 | Tap your name on a post | Player card shows 👑 |
| 8 | Admin: deny one of your 16 squares | 👑 gone; list says bonus challenges are locked; done bonus stays ✓, no ✏️ Edit |
| 9 | Admin: approve it again | 👑 back; bonus challenges open again |
| 10 | Admin: deny a bonus completion in the feed | Its row shows ✗; "+N bonus" drops by 1 |
