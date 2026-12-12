# Update: 🥟 bingo squares use an already-posted dumpling

## What changes
- **The Post form has no bingo picker anymore.** Posting a dumpling never completes a bingo square.
- **🥟 squares** (challenges marked "needs dumpling") are completed on the **Bingo tab**: tap the square and pick one of
  your posted dumplings. Only your own dumplings that still count are listed (not denied, not edited away).
  The same dumpling can be used for more than one square. No dumplings yet? The sheet links to the Post tab.
- **Denying a bingo square never denies its dumpling.** The dumpling keeps counting for score/XP; the player can
  pick a dumpling again to resubmit the square. (Denying the *dumpling* still makes its squares stop counting.)
- **If a square's dumpling is denied or removed from its post**, the square shows ✗ on the board and the sheet says
  to pick another. Re-picking starts the square fresh (new completion time).
- **Editing a post keeps its squares** attached to the edited dumplings, with the same completion time.
- Squares completed the old way (from the Post form) are kept as they are.

## Setup (order matters)
1. Test project first, then prod: run `supabase/migrations/011_bingo_pick_dumpling.sql`
   (`iconv -f utf-8 -t utf-16le supabase/migrations/011_bingo_pick_dumpling.sql | clip.exe`). Safe to run twice.
   It needs 009 (already run).
2. Then push the code. The new Bingo tab calls `bingo_mark_dumpling`, which only exists after 011.
   (Old pages still open on phones keep working: the server just ignores their bingo picker.)

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | Post tab | No "Counts for a bingo square" dropdown |
| 2 | Bingo tab → tap a 🥟 square (with no posts yet) | "Post one first" + button to the Post tab |
| 3 | Post a dumpling, back to the 🥟 square | It's listed (name × count, restaurant, time); pick it → square ✓ |
| 4 | Pick the same dumpling for a second 🥟 square | Allowed; both ✓ |
| 5 | Tap a normal (non-🥟) square | Usual photo/note/pin form, unchanged |
| 6 | Admin: deny that bingo square in the feed | Square ✗; the dumpling post is NOT crossed out and still counts |
| 7 | Player: open the denied square, pick a dumpling | "Resubmit with this dumpling" → ✓ again |
| 8 | Admin: deny the dumpling itself | Its squares show ✗ on the owner's board; the sheet says pick another |
| 9 | Edit a post that a square uses (change the count) | Square stays ✓ with the same time |
