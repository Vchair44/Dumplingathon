# Winni's Dumplingathon: project context for Claude Code

Party web app for Winni's birthday (party Dec 12, 2026; game runs ~2 weeks for 40–50 people).
Built by Vish (the user, MCS UIUC / BS GT, first website) with Claude in claude.ai chat, then moved here.
Live at **https://dumplingathon.com** (admin: **/admin**). Players use phones; mostly non-technical.

## How the user likes to work
- Technically precise communication. Staged implementation, **explicit invariants**, and
  **debug instrumentation at every step** (`?debug=1` panel + `debugLog()`; keep adding events).
- Every DB change ships as a **new, non-destructive, re-runnable migration**; never edit applied ones.
- Ask before big or ambiguous changes; the user and their brother iterate on a design doc.
- Deliver: code change + migration + a short UPDATE_*.md (setup steps + checks table) like the existing ones.

## Stack
- React 19 + TypeScript + Vite (`npm run dev`, `npm run build`, `npm run lint`). Node ≥ 20.19 (use nvm 22 in WSL).
- Supabase (free tier): Postgres + RLS, Storage bucket `photos` (public), Realtime, Auth (admins only).
- Vercel hosting, auto-deploy on push to `main`. `vercel.json` rewrites `/admin` → `index.html`.
- Env: `.env.local` with `VITE_SUPABASE_URL` (origin only, no path) and `VITE_SUPABASE_ANON_KEY` (publishable key).
- Dev box: Windows + WSL Ubuntu, repo at `~/dumplingathon`. SQL goes to Supabase via copy/paste:
  `iconv -f utf-8 -t utf-16le <file.sql> | clip.exe` → Supabase SQL Editor → Run.

## Layout
```
supabase/schema.sql              base tables (⚠ re-running WIPES data: never on prod)
supabase/migrations/002..015     applied in order on prod (see "Deployed state"; 009 may run after 010)
src/App.tsx                      shell: header (account chip, countdown, total), tabs, routing
src/config/fields.ts             form definition (labels, order, rating emojis): edit here to change fields
src/config/ranks.ts              "Stomach capacity" titles (passport list) + dumpling thresholds, shown in the feed
src/components/                  Account, Admin, Bingo, DumplingForm, Feed, FieldInput, Framed (passport corners),
                                 Home, Md (markdown), Photo, PhotoInput, DebugPanel
src/lib/                         appState (freeze), bingo, geo, live (realtime), photos, session (PIN auth),
                                 submit, supabase (client + admin device key), totals, types, router, formModel, debug
scripts/test-db-sql.sh           SQL bundle that sets up/RESETS the TEST Supabase project (guarded vs prod)
public/                          favicons (Noto 🥟), ida-seal.webp, corner*.webp (alpha masks; every .card/.post/.sheet gets corners via ::before), og.png
tests/db/run.sh                  throwaway Postgres w/ Supabase stubs → all migrations twice → invariant tests
tests/e2e/run.sh                 Playwright vs a fake backend: every flow + RPC-signature + header checks
UPDATE_*.md, ADMIN.md, BINGO.md, STAGES_2-4.md   per-release notes the user followed (setup + checks)
```
Routes: `#home` (default) · `#log` · `#bingo` · `#board` (= "Leaderboard" tab: boards + feed) · `/admin` (real path).

## Core model and invariants (enforced in Postgres, not just UI)
- **Never delete game rows.** Hosts flip `excluded` (shown to users as "Denied"). Leaderboards and views count
  only non-excluded, non-`replaced` rows, so un-denying restores everything exactly.
- **No "approve".** Everything counts until denied. Denied posts stay visible, crossed out. The owner can
  **edit** any of their own visits from the feed (`edit_visit`, any visit since 009; "Edit & resubmit" when denied):
  old entries are marked `replaced`, new ones inserted; a linked bingo square keeps its `completed_at`.
  A denied bingo square can be re-marked (counts from the new time). A counted, non-dumpling square's
  photo/blur/note can be edited (`bingo_edit_square`, never changes `completed_at`).
- **Family friendly (009):** `clean_text` triggers on players/visits/entries/completions reject player text containing
  a word from `public.banned_words` (no client access; `word` = whole word, `prefix` = starts with; leetspeak,
  spacing, repeats and `*` masking normalised by `_profanity_norm`). Only changed columns are checked on UPDATE.
  No client-side copy of the list: the server error ("Please keep it family friendly: …") is shown as is.
- **Accounts = nickname + PIN, 6–12 digits** (`player_enter`; 012: set PINs need 6–12, sign-in still accepts old 4-digit
  ones; `player_secrets.pin_short` players get a blocking "pick a new PIN" sheet and `_player_from_token` rejects their
  writes until `player_change_pin`). Nicknames unique case-insensitively. PIN bcrypt hashes
  live in `player_secrets` (no client access). Sign-in returns a session token kept in localStorage; **every
  player write takes `p_token`** and the server derives the player. 5 wrong PINs → 5 min lock. Legacy players
  without a PIN are claimed by first sign-in. No device info is stored for players.
- **Single write paths are SECURITY DEFINER RPCs**: `submit_visit`, `edit_visit`, `bingo_lock_board`,
  `bingo_mark`, `bingo_edit_square`, `bingo_unmark`, `player_enter/rename/sign_out`, `player_change_pin` (+ read-only `player_pin_status`), `admin_set_pin`, `admin_rename_player`,
  `admin_register_device`, `bingo_extra_mark/edit/unmark`, `comment_add/delete`, `react_toggle`. Clients can't write tables directly (except admins: `excluded` and settings columns).
- **Game window** (migration 008, `app_settings.frozen/open_at/close_at`): live = !frozen && (open_at null or
  passed) && (close_at null or not reached), on the server clock (`game_is_live()`). `flip_at` is legacy/unused. Triggers block all player inserts/updates while frozen; admins are exempt. Reads are never blocked.
- **Admin = admin user AND approved device.** `/admin` creates a random device key (localStorage) sent as the
  `x-admin-device` header; `is_admin()` checks its SHA-256 in `admin_devices`. While
  `app_settings.admin_enrollment_open` is true, new devices auto-approve; once locked they're pending until an
  approved device approves them. Lockout recovery: `update public.app_settings set admin_enrollment_open = true;`
  Shared admin login: Supabase user `admin@dumplingathon.com`; the page asks only for the password (never in code).
- **Bingo:** 64 challenges, 4×4. Players pick 16 numbers (select / 🎲 random / 🔀 shuffle) and lock in; text is hidden
  until locked; boards are immutable (trigger). Every square takes an optional photo, pin, note and one of the
  player's own counted posted dumplings (`bingo_mark(..., p_entry_id)`, migration 013; one dumpling may serve several
  squares). "Needs dumpling" is retired (`requires_dumpling` column kept, ignored). Posts never complete squares
  (`bingo_position` ignored); editing a post carries attached dumplings over via `replaces_entry_id`. A square counts
  unless retracted/denied/board denied; its dumpling's status never matters, and denying a square never touches the dumpling.
  Admins replace the whole challenge list by pasting (`admin_replace_challenges`, atomic; extras deactivated). First-bingo and blackout times
  are computed by views (`bingo_standings`), so exclusions recompute both ways. Squares can carry a pin + address.
- **Blackout bonus (014):** with a current blackout (16 counted squares, board not denied) a player may complete any
  other active challenge: a `bingo_completions` row with `position` NULL + `challenge_number` (CHECK: exactly one set;
  one per board+number). RPCs `bingo_extra_mark/edit/unmark`; mark/edit need the blackout, unmark always works; losing
  the blackout keeps done extras. `bingo_counted` = squares only, so all square stats are unchanged; `bingo_standings`
  adds `extras`, `extras_last_at`. Crowns = `crownTier(standing, challenges)`: **silver** 👑 (greyed via CSS, "Blackout!")
  for a current blackout; **gold** 👑 ("Completionist much?") once every other active challenge is a counted bonus too
  (all 64). Shown via `<CrownFor>` on feed posts, header chip, player card, Bingo board only. Client code must use `challengeOf(c, numbers)`, never `numbers[c.position]`.
- **Comments + reactions (015):** `post_comments` / `post_reactions` target exactly one post (`visit_id` XOR
  `completion_id`). Writes only via `comment_add`, `comment_delete` (author sets `deleted`), `react_toggle` (flips
  `active`; keys heart/yum/fire/dumpling/lol ↔ ❤️😋🔥🥟😂 in `src/lib/social.ts`). Admins flip `excluded`. RLS: players
  never receive deleted/denied comments or inactive reactions; admins also get denied comments. Freeze + clean_text apply.
  UI: `<PostSocial>` under each feed post (newest comment + "View all N").
- **Photos:** optional, shrunk on-device to ≤1600px JPEG (~300–700 KB), path `photos/<player_id>/<uuid>.jpg`.
  Submit waits for uploads; the DB verifies that the photo exists and belongs to the player.
  Owners can set `photo_blur` (009) per photo; `<Photo blur>` shows it behind "tap to view" (courtesy, not access control).
  Each upload also stores a best-effort thumbnail `<uuid>_t.jpg` (≤640px, ~30–60 KB); rows never reference it
  (photo_path CHECK rejects `_t`). Display photos only via `<Photo>` (thumb, falls back to full; tap = full).
- **Markdown** (`<Md>`) for host-edited text only (home blurb, rules, challenges); no raw HTML; inline-only in
  tight spots. Player notes stay plain text.
- **Test site:** test.dumplingathon.com = branch `test` + a second Supabase project, `VITE_SITE_LABEL=TEST`
  (purple banner). Run migrations on the test project first.
- **Realtime:** components refetch on any change ("refetch, don't patch"); 30 s polling only while realtime is down.
- Idempotent submits via `client_submission_id`.
- **Leaderboard tiebreaks** (client, `Feed.tsx` `sort` arrays; identical arrays share a medal): Score board = score → XP
  (total eaten) → earliest `leaderboard.last_counted_at`. 🏅 Rank board = XP (`total_dumplings`, shows stomach title) →
  earliest `last_counted_at`. Bingo board = rows (bingos) → squares → bonus challenges
  (`extras`) → earliest of the latest counted square/bonus (blackouts therefore rank first).
- **Scoring (migration 010):** score = counted dumplings, max 3 per restaurant per player (all visits; restaurant matched by
  `restaurant_key()` = lower/trim/collapse spaces). Views only: `visit_scores` (visit's share, oldest visit first) and
  `leaderboard.score`. The leaderboard ranking and the header total ("Dumplings destroyed") use score.
  **Dumpling XP** = `leaderboard.total_dumplings` (every counted dumpling, no cap) drives rank bars, stomach titles and the
  header chip ("N XP to level up"); title scale = max(30, top XP). Posts show eaten + "N scored".
  Client never computes either number (`src/lib/totals.ts` reads them).

## Deployed state (verify with the user before assuming)
- Prod DB has had schema.sql + migrations 002–005 applied, and the v5 code deployed (as of 12/11 night).
- **v6 (this repo state: migration 006 = site total, bingo pins, admin device allowlist) was delivered but may
  not be applied/pushed yet.** 006 drops the old `bingo_mark(uuid,int,text,text)`, so the migration and the
  code push must happen together. Ask: "Did you run 006 and push v6?" before making changes that build on it.
- 007 (photo thumbnails) + leaderboard tab were pushed 12/11; ask whether 007 ran.
- 012 (PINs 6–12 digits, UPDATE_pin6.md): push the code, then run 012 right after. Ask whether 012 ran.
- 010 (scoring, UPDATE_scoring.md): run before pushing the code that reads `leaderboard.score`. Ask whether 010 ran.
- 011 (bingo: pick a posted dumpling, UPDATE_bingo_pick.md): needs 009; run before pushing (new client calls `bingo_mark_dumpling`).
- 013 (optional square attachments + challenge paste, UPDATE_bingo_optional.md): run before pushing (bingo_mark gains p_entry_id).
- 014 (blackout bonus challenges + crown, UPDATE_blackout.md): run before pushing. Ask whether 014 ran.
- 015 (comments + reactions, UPDATE_comments.md): run before pushing (the feed reads the new tables). Ask whether 015 ran.
- 008 (game window) + markdown + branding + test-site support: delivered in UPDATE_window_markdown_brand.md;
  008 and the push must go together. Ask whether 008 ran and whether the test site exists yet.
- 009 (edit own posts, photo blur, banned words): UPDATE_edit_blur_clean.md. **Run 009 before pushing** the code
  (the new client selects `photo_blur` and calls `bingo_edit_square`; the old client is fine with 009). Ask whether it ran.
- Device enrollment: the user plans to enroll 6 devices (theirs, Winni's, and the brother's laptop and phone), then lock.
- Test data was cleaned of swear words by the user.

## Open items / decisions
- **Emojis and colors are being decided now.** Rating emojis are placeholders in `src/config/fields.ts`
  (`emoji:`); colors are CSS variables at the top of `src/index.css`. Expect a theme pass when assets arrive.
- Decided NO: trivia, max-per-restaurant limit.
- Photo bandwidth: fixed by thumbnails (migration 007, `UPDATE_photo_thumbs.md`). Free-tier egress is 5 GB
  uncached + 5 GB cached/month. Pre-007 photos have no thumb and load full size via fallback (no backfill).
- Free Supabase projects pause after ~1 week without traffic.

## Verify every change
1. `npm run build && npm run lint` (warnings about set-state-in-effect / only-export-components are known).
2. DB: `tests/db/run.sh` (needs local Postgres; see the header of the script). Add a test file for new invariants;
   tests print values under `==` headings. Don't forget: admin steps need an enrolled device header (see the tests).
3. UI: `tests/e2e/run.sh` (Playwright, fake backend). Extend `tests/e2e/mock_e2e.py` for new flows and add each
   new RPC to `SIG` so parameter names are checked against the SQL. Selector gotcha: Playwright `text=Foo` is a
   substring match and has repeatedly hit hint text instead of the button; prefer `button:has-text("Foo")`.
4. Then the user tests on real phones against prod using the checks table in the UPDATE_*.md you write.

## Gotchas learned the hard way
- `VITE_SUPABASE_URL` must be the bare origin (a `/rest/v1/` suffix caused "Invalid path specified").
- Vite reads env only at startup and Vercel bakes env vars in at build time (redeploy after changing them).
- Keep the project in the WSL filesystem (not /mnt/c, not OneDrive).
- Unzipping on Windows can drop dotfiles (.env.example, .gitignore). `.env.local` must stay ignored (`*.local`).
- `create or replace function` can't rename parameters or change their types; drop the old signature first, and
  drop *every* old write function that trusted a client-sent player_id.
- Policies depend on `is_admin()`; keep its signature `() → boolean` and change only its body.
