# Update: accounts, merged Feed, bingo self-pick, deny + resubmit

## What changed
**Accounts (nickname + 4-digit PIN)**
- Nicknames are unique (case-insensitive). Sign in on any device with the same nickname and PIN. No device info is stored, only a random sign-in token in the browser.
- Your nickname sits in the **top-left on every page**. Tap it to sign in, rename yourself (old entries show the new name too), or sign out.
- Typing a nickname that doesn't exist asks "Create it?", so a typo doesn't silently make a second player.
- 5 wrong PINs lock that nickname for 5 minutes. **Admin → Home → Players** lets you reset a PIN or rename anyone.
- **Existing test players** (from before this update) have no PIN yet. The first person to sign in with that nickname sets it. Duplicate names were renamed once (the second "S" became "S 2").

**Tabs:** 🏠 Home · 🥟 Log · 🎯 Bingo · 📰 Feed
- **Feed** = both leaderboards (🥟 Dumplings with Most eaten / Most unique, and 🎯 Bingo), each showing the top 5 with medals and **Show everyone**, followed by **one merged feed** of dumpling posts and bingo squares. You can search by player, restaurant, dumpling or challenge, and filter All / Dumplings / Bingo.
- Ratings show as emojis in the feed. 5-star entries get a gold 🌟 5/5 badge.

**Deny + resubmit (no "approve")**
- Everything counts until a host denies it. Denied posts **stay in the feed, crossed out**.
- The owner sees **✏️ Edit & resubmit**, with the form prefilled, photos included. Resubmitting counts it again, and you can deny it again. Old versions are kept, never deleted.
- A denied bingo square can be resubmitted from the player's board.
- Hosts deny right from the feed: **/admin → Feed** shows ✗ Deny / ↩ Undo on every post and every dumpling.

**Bingo**
- **64 challenges** (placeholders 35–64 added), still a 4×4 board.
- Board setup: **tap to select** numbers, **🎲 Random** fills the rest, **🔀 Shuffle** rearranges, **🔒 Lock in** (tap twice). Challenges stay hidden until locked. Picks are remembered if the page reloads. Players can pick while frozen, but can only lock in once the game is live.
- **🥟 Challenges that need a dumpling:** tick "🥟 needs dumpling" in Admin → Bingo. Those squares can only be completed by logging a dumpling: tapping one jumps to the Log tab with that square preselected. Every dumpling card in the Log form also has an optional **"Counts for a bingo square"** picker. If that dumpling gets denied, the square stops counting too.

**Log form**
- Order is now **Dumpling kind → photo → count → ratings**. The big "Restaurant" / "Dumpling #1" titles are gone.
- **📍 Use my location** (above Notes) pins you and fills in the address, plus the restaurant name when OpenStreetMap knows the place. It only fills empty fields.
- Notes placeholder: *Why is this a dumpling? e.g. "this is a dumpling because Winni said so"*.
- Ratings are tap-the-emoji (😋 🧱 🤲 🌶️ ⭐). These are **placeholders until your assets arrive**: change them in `src/config/fields.ts` (`emoji:`).

**Other**
- Title "Winni's Dumplingathon"; the browser-tab icon is the Noto Color Emoji 🥟.
- A countdown appears in the header **and the browser tab title** while a timer is set.
- URLs in the Home text become links (for the Partiful link).
- Bandwidth saver: open pages no longer re-download data every 30 s while live updates are working.

## Setup (about 10 min)
### 1. Copy in the new code (WSL)
```bash
rm -rf /tmp/dump-new && mkdir /tmp/dump-new
unzip -q /mnt/c/Users/vmcdf/Downloads/dumplingathon-v5.zip -d /tmp/dump-new
cd ~/dumplingathon
rm -f src/components/Board.tsx public/favicon.svg public/icons.svg     # removed in this version
cp -r /tmp/dump-new/dumplingathon/src/.      src/
cp -r /tmp/dump-new/dumplingathon/supabase/. supabase/
cp -r /tmp/dump-new/dumplingathon/public/.   public/
cp /tmp/dump-new/dumplingathon/index.html /tmp/dump-new/dumplingathon/UPDATE_12-11.md .
npm run build        # should end with "built in …"
```

### 2. Run the migration
```bash
iconv -f utf-8 -t utf-16le supabase/migrations/005_accounts_resubmit_bingo2.sql | clip.exe
```
In the Supabase SQL Editor, paste and click **Run**. It's non-destructive and safe to re-run.
⚠️ Run it **right before you push**. It replaces the old submit functions, so the currently deployed site can't submit until the new code is live (about a minute).

### 3. Deploy
```bash
git add -A && git commit -m "Accounts, merged feed, bingo self-pick, resubmit" && git push
```
Then on your phone, sign in with your test nickname and a PIN to claim it.

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | New player | Tap **Sign in** → new name + PIN → "Create it?" → chip shows 👤 name |
| 2 | Second device | Same name + PIN on another phone → same player, same totals |
| 3 | Taken name | Existing name + wrong PIN → "Wrong PIN for that nickname" |
| 4 | Rename | Rename yourself → old feed posts show the new name |
| 5 | Bingo setup | Select a few, Random, Shuffle, Lock in → challenges appear; reload keeps the board |
| 6 | Dumpling challenge | Admin: tick 🥟 on a challenge on your board. Tap that square → Log tab with it preselected. Submit → square ✓ |
| 7 | Deny → resubmit | Admin Feed: Deny a post → crossed out everywhere, totals drop. Owner: Edit & resubmit → counts again, shows "edited" |
| 8 | Linked deny | Deny a dumpling that completed a square → that square stops counting |
| 9 | Location | 📍 Use my location fills the address (and name, if it's a known place) |
| 10 | Leaderboards | Top 5 with 🥇🥈🥉, "Show everyone" expands; tap a bingo player → their board |

## Not in this update
- **Max-per-restaurant rule** (e.g. 2 of each dumpling type): your notes said "may". Easy to add once decided.
- **Cleaning test data** (swear words, lowering counts): I can't see your database. Fix names in **Admin → Home → Players**, deny posts in **Admin → Feed**, or edit text and counts directly in **Supabase → Table Editor** (`dumpling_entries.name`, `.count`, `.notes`).
- **Trivia**, and final **assets/colors**.

## Invariants (tested against Postgres 16)
- **A1–A5:** unique nicknames; PINs stored only as bcrypt hashes in a table no client can read; every write takes a session token (old ID-trusting functions dropped); 5-strike lockout; legacy players claimed by first sign-in; admin PIN reset.
- **R1:** no approve, only deny. Denied rows stay visible. The owner can edit and resubmit a denied visit; old entries are marked `replaced`, never deleted. Denied squares can be re-marked.
- **B7:** players lock in exactly 16 distinct, active challenge numbers; the board never changes after that.
- **B8:** 🥟 challenges can only be completed via a logged dumpling, and count only while that dumpling counts.
