# 🎯 Bingo

## How it plays
- On the **🎯 Bingo** tab, a player taps **Deal me a board** and gets a random 4×4 board drawn from the challenge list. The server picks the numbers, so there's no hand-picking, and **the board is locked**: no rerolls, ever.
- Tapping a square shows the full challenge. **Mark complete** takes an optional proof photo and note. Squares in a finished row, column or diagonal are outlined. Getting a bingo or blackout shows a celebration banner.
- Players can **unmark** their own squares (tap twice to confirm). If they re-mark later, the square counts from the new time.
- **Standings** shows each player's squares, bingo count, first-bingo time and blackout time. It also has a milestones list ("X got their first BINGO at 3:42 PM") and a feed of the latest squares with photos. Tap a player to see their board.
- **Ranking:** blackouts first (earliest wins), then most bingos, then earliest first bingo, then most squares.
- Players use the same nickname and identity as the Dumplingathon.

## Admin
`#admin` now has **🥟 Dumplings | 🎯 Bingo** tabs. In Bingo, each player's board lists its marked squares with photos.
- Toggling a **single square** to Excluded means it doesn't count, and the player sees it as ✗ and can't re-mark it.
- Toggling the **whole board** means nothing on it counts, and the player is removed from standings.

Excluding a square in a line removes that bingo, and first-bingo and blackout times are recalculated. Un-excluding restores them exactly.

## Setup (about 10 min)

### 1. Copy in the new code (WSL)
```bash
rm -rf /tmp/dump-new && mkdir /tmp/dump-new
unzip -q /mnt/c/Users/vmcdf/Downloads/dumplingathon-bingo.zip -d /tmp/dump-new
cp -r /tmp/dump-new/dumplingathon/src/.      ~/dumplingathon/src/
cp -r /tmp/dump-new/dumplingathon/supabase/. ~/dumplingathon/supabase/
cp /tmp/dump-new/dumplingathon/BINGO.md ~/dumplingathon/
cd ~/dumplingathon && git status
```

### 2. Run the migration
```bash
iconv -f utf-8 -t utf-16le supabase/migrations/003_bingo.sql | clip.exe
```
In the Supabase SQL Editor, paste and click **Run**. It's non-destructive and safe to re-run, and it never overwrites challenge text you've edited.

**Check:** Table Editor shows `bingo_challenges` (34 placeholder rows), `bingo_boards` and `bingo_completions`.

### 3. Fill in the real challenges
**Table Editor → bingo_challenges:** edit the `text` cell of each row. Text edits show up live on everyone's boards, even mid-party.
- **More than 34 challenges:** insert rows with the next numbers (35, 36, …). In SQL:
  ```sql
  insert into public.bingo_challenges (number, text) values
    (35, 'Eat a dumpling with chopsticks in your non-dominant hand'),
    (36, 'Get a stranger to recommend a dumpling');
  ```
- **Retiring a challenge:** set `active = false`. It won't be dealt onto new boards, though boards that already have it keep it.
- ⚠️ **Finalize the list before guests deal their boards.** A board is drawn from whatever challenges are active at that moment and never changes afterward.

### 4. Test, then deploy
```bash
npm run dev     # http://localhost:5173/?debug=1#bingo
git add -A && git commit -m "Bingo" && git push
```

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | Deal | Deal me a board → 16 squares. Reload: same board. A second phone gets a different board |
| 2 | Locked | No reroll button exists. Debug log shows `rpc.bingo_get_or_create_board.ok` once |
| 3 | Mark + photo | Mark a square with a photo → 📷 on the square. Photo shows in Standings → Latest squares |
| 4 | Bingo | Mark 4 in a row → "🎉 BINGO!", line outlined, Standings shows 1 bingo + time |
| 5 | Unmark | Unmark one square of that line → bingo count drops to 0, first-bingo time clears |
| 6 | Live | Standings open on phone A; mark on phone B → A updates within ~2 s |
| 7 | View others | Tap a player in Standings → their board + completed squares with photos |
| 8 | Admin square | Exclude a square in a completed line → bingo gone on all phones; player sees ✗ and can't re-mark. Un-exclude → restored with the original time |
| 9 | Admin board | Exclude a board → player vanishes from standings and sees "not counting" banner |
| 10 | Edit text | Change a challenge's text in Table Editor → boards show the new text within ~2 s |

## Before the party: clear test data
```sql
truncate public.bingo_completions, public.bingo_boards;   -- bingo only; keeps challenges and players
```
(For the Dumplingathon reset, see STAGES_2-4.md.)

## Invariants (tested against Postgres 16)
- **B1:** one board per player, server-dealt, 16 distinct numbers, locked forever (a trigger blocks edits, even from admins).
- **B2:** players mark or unmark only their own squares, through the server functions. Unmarking never deletes the row.
- **B3:** a square counts only if it's not unmarked, not excluded, and on a board that isn't excluded.
- **B4:** first bingo = the earliest moment any of the 10 lines was fully counted; blackout = the moment the 16th square counted. Both are computed live, so exclusions in either direction recalculate correctly.
- **B5:** admins can only flip `excluded`. A square the hosts excluded can't be re-marked by the player.
- **B6:** proof photos are optional; any photo given must really be uploaded and belong to that player.
