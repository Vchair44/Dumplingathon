# 🥟 Dumplingathon: Stages 0–1

A party web app. Players open a link, set a nickname, and log restaurant visits with the dumplings they ate.
Built with React + TypeScript (Vite), Supabase (Postgres) and Vercel hosting. No accounts needed for players.

## Stage 0: get it running (about 30 min)

### 1. Run locally
```bash
npm install
cp .env.example .env.local      # fill in after step 2
npm run dev                     # http://localhost:5173
```
Without `.env.local` the page still loads and shows a red "not configured" banner. That's expected.

### 2. Create the Supabase project
1. Go to <https://supabase.com>, then New project. Pick a region near the party and save the DB password somewhere.
2. Open **SQL Editor**, then New query, paste all of `supabase/schema.sql`, and click **Run**. It should say "Success. No rows returned."
3. Open **Project Settings → API** (or **API Keys**). Copy the **Project URL** and the **anon / publishable** key into `.env.local`.
   Never use the `service_role` / secret key in this app.
4. Restart `npm run dev`. The red banner should disappear.

### 3. Deploy
1. Push to GitHub:
   ```bash
   git init && git add -A && git commit -m "Stage 0-1"
   gh repo create dumplingathon --private --source=. --push   # or create the repo on github.com
   ```
2. Go to <https://vercel.com>, choose Add New, then Project, and import the repo. Vite is auto-detected.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the same values, then Deploy.
4. Every `git push` to `main` redeploys. If you change an env var, trigger a redeploy, because Vite bakes env vars in at build time.

**Stage 0 check:** the Vercel URL loads on your phone over cellular data, with no red banner.

## Stage 1: the form

### Checks (run all of these before moving on)
| # | Check | How |
|---|---|---|
| 1 | Submission lands in the DB | Submit on your phone. In Supabase **Table Editor**, `restaurant_visits` gets 1 row and `dumpling_entries` gets N rows. |
| 2 | Nickname survives reload | Set a nickname, reload. It's still there. Submit twice: both rows share the same `player_id`. |
| 3 | Rename keeps identity | Change nickname and submit. `players.nickname` updates, `player_id` is unchanged, and old visits keep the old `nickname` snapshot. |
| 4 | No double submits | Tap Submit rapidly. Only one visit row appears. |
| 5 | Safe retry | Turn on airplane mode and submit (it fails, but the form keeps your entries). Turn airplane mode off and submit again. Exactly one row appears. |
| 6 | Validation | Leave Final rating blank, or enter count `0` or `1.5`. The submit is blocked with a red message on the field. |
| 7 | `?name=` prefill | Open `/?name=Winni` in a fresh private window. The nickname is pre-filled. |

### Debug panel
Add `?debug=1` to the URL (it stays on for that tab). It shows `player_id`, whether localStorage is working, the Supabase host,
and a live log of every request and response, including timings and the exact JSON sent. **Ping DB** shows row counts.
Everything is also printed to the browser console.

## Changing the form fields
Edit **`src/config/fields.ts`** only.
- **New optional question** (e.g. `{ key: 'soup_level', label: 'Soup level', type: 'rating', storage: 'extras' }`): add one line. No database change needed. It's saved in the row's `extras` JSON.
- Field types: `text`, `textarea`, `int`, `rating` (1–5; tap the selected number again to clear an optional rating).
- On startup, `assertFieldConfig()` throws a clear error if the config disagrees with the DB, for example a `storage: 'column'` field with no matching column, or a duplicate key.
- Turning a field into a real DB column (so the leaderboard can sort by it) needs a matching change in `schema.sql` (the table **and** `submit_visit`) plus `VISIT_COLUMNS` / `DUMPLING_COLUMNS`.

## Database invariants (enforced by Postgres, not just the UI)
See the header of `supabase/schema.sql`. In short:
- **No deletes, ever.** Each row has an `excluded` flag; Stage 2 leaderboards will count only rows where it is false.
- **Players can't write tables directly.** The only write path is the `submit_visit()` function, which saves the visit and all its dumplings in one transaction (all or nothing).
- **Only `excluded` can be changed, and only by admins** (rows in `public.admins`; set up in Stage 4).
- **Retries never duplicate** (each form has a `client_submission_id`, and the function returns the existing visit if it sees the same one again).
- **Range checks:** count 1–500, ratings 1–5, non-blank names with length caps.
- `dumpling_entries.name_key` is a normalized copy of the name (`"  Pork  XLB "` becomes `"pork xlb"`), ready for counting unique dumplings in Stage 2.

These were tested against Postgres 16 using anon, non-admin and admin roles.

⚠️ Re-running `schema.sql` **wipes these tables**. That's fine before the party, never during it.
⚠️ Free Supabase projects pause after about a week without traffic. Open the site the day before the party.

## Project layout
```
supabase/schema.sql          tables, submit_visit(), permissions
src/config/fields.ts         ← form definition (edit this)
src/lib/formModel.ts         validation + splitting values into columns/extras
src/lib/player.ts            player_id + nickname persistence
src/lib/submit.ts            the one network write
src/lib/debug.ts             debug log store (?debug=1)
src/components/              FieldInput, DumplingForm, DebugPanel
```

## Stages 2–4
See **STAGES_2-4.md**: photos, live leaderboard and feed, admin.

## (old) Next: Stage 2
Leaderboard views (`sum(count)`, `count(distinct name_key)`, filtered on `excluded`), plus a live feed using Supabase Realtime.
