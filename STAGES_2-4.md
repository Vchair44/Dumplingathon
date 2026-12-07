# Stages 2–4: photos, leaderboard and live feed, admin

## What's new
- **Photos (optional).** Restaurant and dumpling photos are both optional; entries without one show a 🥟 placeholder on the board. Photos are shrunk on the phone to about 300–700 KB and upload as soon as they're picked. Submit waits until every upload has finished.
- **Board** (`#board`). Live leaderboard (**Most eaten** / **Most unique**) plus a feed of the 30 latest submissions with photos. Updates within about a second of a submission, and refreshes every 30 s as a fallback.
- **Admin** (`#admin`, not linked anywhere). You and Winni sign in and see every submission, including excluded ones. Tap **✓ Counted / ✗ Excluded** on a whole visit or on a single dumpling entry. Changes appear on everyone's board right away and can be undone.

Links to share: `https://dumplingathon.com/` (log) and `https://dumplingathon.com/#board`. The board also works well on a TV or laptop at the party.

## Setup (about 15 min)

### 1. Copy in the new code
Copy these files into `~/dumplingathon`, replacing the old ones:
```
supabase/migrations/002_stages_2_to_4.sql   (new)
src/App.tsx  src/index.css
src/config/fields.ts
src/lib/{supabase,formModel,photos,live,types,router}.ts
src/components/{FieldInput,DumplingForm,PhotoInput,Board,Admin}.tsx
```
The simplest way is to unzip the new zip next to your current folder and copy the `src/` and `supabase/` folders over your existing ones. Don't copy `.env.local` over; yours already has the right values.

### 2. Run the migration
In Supabase **SQL Editor**, paste all of `supabase/migrations/002_stages_2_to_4.sql` and click **Run**.
- It **keeps existing data**. Do **not** re-run `schema.sql`, because that wipes everything.
- It's safe to run again if you need to.

**Check:** **Storage** has a public `photos` bucket, and the query below lists both tables:
```sql
select tablename from pg_publication_tables where pubname = 'supabase_realtime';
```

### 3. Create admin logins
1. **Authentication → Users → Add user → Create new user.** Enter your email and a password, and tick **Auto Confirm User** if offered. Repeat for Winni once you have her email.
2. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up". Strangers couldn't do anything as non-admins, but there's no reason to allow it.
3. In the SQL Editor:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email in ('you@example.com', 'winni@example.com')
   on conflict do nothing;

   select u.email from public.admins a join auth.users u on u.id = a.user_id;  -- check
   ```
   You can add Winni later the same way; it takes effect immediately.

### 4. Test locally, then deploy
```bash
npm run dev           # test at http://localhost:5173/?debug=1
git add -A && git commit -m "Stages 2-4: photos, board, admin" && git push
```
Vercel redeploys on push. No new environment variables are needed.

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | Photo optional | Submitting with no photos works, and the feed shows 🥟 placeholders |
| 2 | Upload | Picking a photo shows a preview. The debug log shows `photo.compressed` (output under 700 KB) and `photo.upload.ok`. The file appears in Storage → photos |
| 3 | Submit waits | While a photo is uploading, the button says "Waiting for 1 photo…" |
| 4 | Camera + library | On a phone, the photo button offers both taking a photo and choosing one |
| 5 | Live board | Board open on phone A, submit on phone B: A updates within about 2 s. The dot says **● live** |
| 6 | Unique count | Logging "Pork XLB" and "pork xlb " counts as 1 unique |
| 7 | Background recovery | Lock phone A for a minute, unlock: the board refreshes (debug: `live.board.loaded {why: "visible"}`) |
| 8 | Admin toggle | On `#admin`, excluding a visit removes it from the feed and lowers the totals on other phones. Un-excluding restores both |
| 9 | Partial exclude | Excluding one dumpling entry lowers the totals by just that entry's count |
| 10 | Non-admin | A signed-in user who isn't in `admins` sees "Not an admin" and can't toggle anything |

Old test rows from stage 1 have no photos; they show the 🥟 placeholder and count like any other entry. Exclude them in Admin, or wipe all game data before the party with:
```sql
truncate public.dumpling_entries, public.restaurant_visits, public.players;
```
(Photos already uploaded stay in Storage. Delete them in **Storage → photos** if you want a clean slate.)

## Invariants added (tested against Postgres 16)
- **I6:** photos are optional, but any photo an entry points to must exist in Storage, under the submitting player's own folder.
- **I7:** photos can be uploaded but never overwritten or deleted by players.
- **I8:** leaderboard and feed count only rows where neither the entry nor its visit is excluded. Excluding is reversible.
- **I9:** the board refetches after any change rather than updating itself piece by piece, so a missed realtime event only delays the board; it never leaves wrong numbers.
- **A0:** the admin page treats an update that changed 0 rows as an error, instead of silently reporting success.

## Debug log events (`?debug=1`)
`photo.compressed`, `photo.upload.ok/error`, `live.board.channel` (SUBSCRIBED = live), `live.board.event`, `live.board.loaded {why, ms}`, `admin.is_admin`, `admin.toggle {rows}`.
