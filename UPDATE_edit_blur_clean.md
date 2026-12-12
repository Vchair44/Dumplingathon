# Update: edit your own posts · photo blur · family-friendly filter (migration 009)

## What's new
- **Edit any of your own posts** from the Leaderboard tab's feed, not only denied ones.
  - Dumpling posts: **✏️ Edit** opens the full form, pre-filled. A denied post still says **✏️ Edit & resubmit**.
  - Bingo posts: **✏️ Edit** changes the photo, its blur and the note. The square keeps its completion time.
    A square completed by a dumpling shows **✏️ Edit dumpling post**, which opens that post.
  - On the Bingo tab, a done square has **✏️ Edit photo / note**.
  - Edited posts keep their place in the feed and show "· edited".
- **Blur a photo.** Every photo picker (restaurant, each dumpling, bingo proof, and all edit forms) shows
  **🙈 Blur this photo** once a photo is picked.
  - Blurred photos show for everyone behind a "🙈 Tap to view" cover.
  - The first tap only un-blurs. The next tap opens the full photo, like any other photo.
- **No curse words.** The server rejects any nickname, restaurant, location, notes, dumpling name, extra
  text field or bingo note/location containing a banned word. The player sees, for example:
  `Please keep it family friendly: "damn" isn't allowed (Notes).` Their entries stay in the form.

## How it works (invariants)
- **E1** `edit_visit` accepts any visit you own (it used to require a denial). The mechanics are unchanged: old
  dumpling rows are marked `replaced` (never deleted), new ones are inserted, and `edited_at` is set.
  A bingo square linked to an edited dumpling keeps its `completed_at`, so bingo times don't move.
- **E2** New `bingo_edit_square(token, position, photo, note, blur)`. It sets the photo, blur and note to exactly
  what you send, so they can be cleared, and never changes `completed_at`. It refuses squares that are unmarked,
  denied (re-mark those), or completed by a dumpling (edit the post).
- **S3 (unchanged)** Edits are player writes, so they're blocked while the game is frozen.
- **B1** New `photo_blur` column on visits, dumpling entries and bingo completions (default false). This is a
  courtesy, not access control: the image file itself is still public.
- **B2** `photo_blur` is forced to false when there's no photo.
- **B3** `bingo_mark` gains `p_photo_blur DEFAULT false`. Calls from the old site still work.
- **C1** Triggers check text on insert, and on update only for columns that actually changed. Hosts can still
  deny or un-deny old rows that contain bad words.
- **C2** Matching rules:
  - Case-insensitive, with common leetspeak folded (`sh1t`, `$hit`, `b!tch`).
  - Spaced or dotted letters are caught (`f u c k`, `f.u.c.k`), and so are repeated letters (`fuuuck`) and `*`
    masking (`f*ck`, `sh**t`).
  - **word** entries match the whole word only, so "class", "cocktail", "shiitake", "cumin" and "Scunthorpe"
    are fine.
  - **prefix** entries also match longer forms ("fuck" catches "fucking").
- **C3** The list is the table `public.banned_words`, which the app can't read. Manage it in the SQL editor:
  ```sql
  insert into banned_words (word, kind) values ('heck', 'word') on conflict do nothing;  -- add ('word' or 'prefix')
  delete from banned_words where word = 'damn';                                          -- allow again
  select public._profanity_hit('text to test');                                          -- which word would block it
  ```
  Re-running 009 never removes words you added (but it re-adds any default you deleted).
- **Not retroactive:** existing nicknames and posts aren't changed. Hosts can deny any they find.
- **Debug** (`?debug=1`):
  - `feed.edit.open` and `feed.edit.saved` (kind visit/square)
  - `bingo.edit_square`
  - `photo.blur.toggle`, `photo.reveal`
  - `rpc.edit_visit.*` / `rpc.bingo_edit_square.*` (the error text shows the family-friendly message)

## Setup (about 3 min). ⚠ Order matters: run 009 BEFORE pushing
The new site reads `photo_blur` and calls `bingo_edit_square`. Without 009, the feed and bingo marking would
fail. The old site works fine with 009 applied.

### 1. Test site first (if you have it), then prod
```bash
cd ~/dumplingathon
iconv -f utf-8 -t utf-16le supabase/migrations/009_edit_blur_clean.sql | clip.exe
```
Supabase → SQL Editor → paste → **Run**. It adds columns, a table, triggers and functions. It deletes nothing
and is safe to re-run.

Quick check in the SQL editor: `select public._profanity_hit('what the f*ck');` should return `fuck`.

### 2. Push
```bash
git push
```

## Checks (real phone, prod)
| # | Check | Pass if |
|---|---|---|
| 1 | Edit counted post | On the Leaderboard tab, your post (not denied) shows **✏️ Edit**. Change the count and tap **Save changes**. The post updates, shows "· edited", and the totals change |
| 2 | Others' posts | No ✏️ button on anyone else's post |
| 3 | Denied post | Still shows **✏️ Edit & resubmit**; resubmitting makes it count again |
| 4 | Blur on post | Post with a photo and tick **🙈 Blur this photo**. The feed shows it blurred with "Tap to view". One tap un-blurs, the next opens it full size |
| 5 | Blur on edit | Edit that post and untick blur. The photo shows normally after saving |
| 6 | Bingo blur | Mark a bingo square with a blurred photo. It's blurred in the feed, the square sheet and the board viewer |
| 7 | Bingo edit | Bingo tab → done square → **✏️ Edit photo / note**. Change the note and save. The completion time is unchanged |
| 8 | Bingo edit from feed | Your bingo post → **✏️ Edit**, same as 7. On a dumpling-linked square it says **Edit dumpling post** |
| 9 | Curse word in post | Post with notes "this is sh1t". You get the family-friendly error naming **Notes**, and the form keeps your entries |
| 10 | Curse word nickname | Account → rename to something rude. You get the error and the name is unchanged |
| 11 | No false alarms | "Classic pork", "shiitake", "cocktail bar", "assorted", "Scunthorpe" all post fine |
| 12 | Frozen | While frozen, an edit fails with the frozen message |
