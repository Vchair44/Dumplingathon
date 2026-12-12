# Update: bingo setup buttons, optional square attachments, paste all challenges

## What changes
- **Board setup:** three real buttons in one row: **🔀 Shuffle**, **🎲 Random**, **✖ Clear**.
  Random is never greyed out: it keeps your picks and fills the empty spots, and if all 16 are already chosen it
  re-rolls a fresh 16.
- **Completing a square:** every square has the same form, and everything is optional:
  photo, 📍 location pin, **one of your posted dumplings** (dropdown; only dumplings that still count are listed), note.
  The same dumpling can be attached to several squares. Completed squares can be edited (photo, dumpling, note).
- **"Needs dumpling" is gone:** the 🥟 checkbox is removed from the admin challenge list and 🥟 marks are gone from boards.
- **Squares and dumplings are independent:** denying a square never denies its dumpling, and denying a dumpling never
  un-completes a square (deny the square itself if needed).
- **Admin → Bingo → 📋 Paste the whole list:** paste one challenge per line. Line 1 becomes #1, line 2 #2, …
  Leading numbering ("1.", "2)", "- ") and blank lines are removed. Challenges after the last line are deactivated
  (never deleted). Needs 16+ lines, each ≤300 characters. Shows a count + preview, then asks you to tap twice.
  Boards already locked keep their numbers and show the new text.

## Setup (order matters)
1. Test project first, then prod: run `supabase/migrations/013_bingo_optional_paste.sql`
   (`iconv -f utf-8 -t utf-16le supabase/migrations/013_bingo_optional_paste.sql | clip.exe`). Safe to run twice. Needs 009 + 011. (Different from 012_pin_min6.sql, the PIN change: run both.)
2. Then push the code (it sends `p_entry_id` to `bingo_mark` / `bingo_edit_square`, and calls `admin_replace_challenges`).
   Pages already open on phones keep working.

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | Bingo setup (new player) | Shuffle / Random / Clear as three buttons in one row |
| 2 | Random until 16, then Random again | Still tappable; a different 16 |
| 3 | Clear | All picks removed |
| 4 | Locked board → tap any square | Photo, pin, dumpling dropdown, note, all optional; Mark complete with nothing works |
| 5 | Mark a square with a dumpling | Board ✓; sheet says "with 🥟 name at restaurant" |
| 6 | ✏️ Edit that square, set dumpling to None | Saved; same completion time |
| 7 | Admin: deny that dumpling's post | Square stays ✓ |
| 8 | Admin: deny the square | Dumpling post stays normal |
| 9 | Admin → Bingo → 📋 Paste the whole list, paste your list | Count + preview; tap twice; "Saved N challenges: …" |
