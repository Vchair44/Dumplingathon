# Update: new game timer, markdown, branding, test site

## What's new
- **Game timer (admin → Home)**, replacing the old one-shot timer:
  - **Live now** / **Freeze now**: stays that way until you change it (both clear any schedule).
  - **Live now for…** X days/hours/minutes, then frozen.
  - **Start & end time**: frozen until the start, live until the end, then frozen. Leave the end blank to stay open until you freeze it. A start in the past means live right away.
  - The status card shows one line describing what's saved, e.g. "Opens Sat 6:00 PM, closes Sun 9:00 PM."
  - Players see "Game opens in…" before the start and "Game closes in…" while live. After the end, Home says **"🏁 The Dumplingathon is over."**
- **Markdown** in everything you edit in /admin: Home text, dumpling rules, bingo challenges. Use `**bold**`, `*italics*`, `[link text](https://…)`, `- ` for lists, `# ` for headings. Bare links (the Partiful URL) still become clickable, and line breaks are kept. The Home text box shows a live preview while you edit.
  - Rules and bingo challenges allow only inline formatting (bold, italics, links), so a challenge can't break the bingo grid.
  - Raw HTML is shown as plain text, never rendered, and `javascript:` links are removed.
- **Branding:**
  - **Favicon:** the Noto Color Emoji 🥟, now also as PNG, ICO and an Apple touch icon, so it shows on iPhones too (Safari ignores SVG favicons).
  - **Alliance seal** at the top of Home, with "Intraplanetary Dumpling Alliance" underneath. It's cut from the passport cover with the full motto.
  - **Lattice corners** from the passport, on the Home seal card and the "game isn't open" card. The color is the `--frame` variable at the top of `src/index.css` (currently gold `#c8961e`); the shape is a mask, so any color works.
  - **Link previews:** pasting dumplingathon.com in iMessage, WhatsApp or Slack shows the seal and title (`public/og.png`).
- **Test site** support: a purple **🧪 TEST SITE** banner appears when `VITE_SITE_LABEL` is set (only on the test deployment). `scripts/test-db-sql.sh` builds the SQL for the test database. See "Test site setup" below.

## Invariants
- **S2'** live = not frozen AND (no start, or start passed) AND (no end, or end not reached), on the **server's** clock. All player writes are still blocked outside it, admins are exempt, and reads are never blocked.
- **S2''** The end must be after the start (enforced in the DB).
- **M1** Migration 008 converts whatever timer is set right now into the new form, so the current countdown keeps working. The old `flip_at` column stays but is no longer used.
- **K1–K4** Markdown is safe: no raw HTML, unsafe links removed, inline-only where space is tight. See `src/components/Md.tsx`.
- **G1** The test-database SQL refuses to run on the real database: it stops if there are players but no test marker, and then nothing runs at all.
- **Debug** (`?debug=1`): `admin.schedule` (what you saved), `app_state.window_change` (fires on the phone when the game opens or closes), `app_state` now includes `open_at` and `close_at`.

## Setup: real site (about 3 min)
⚠ Run 008 and push straight after: the old admin page can't set the new timer.
```bash
cd ~/dumplingathon
iconv -f utf-8 -t utf-16le supabase/migrations/008_game_window.sql | clip.exe
```
Supabase (**real** project) → SQL Editor → paste → **Run**. Then:
```bash
git push
```
Then open /admin → Home and check that the one-line summary says what you expect. If you had a timer set, it should now read "Opens …".

## Test site setup (one time, about 15 min)
Gives you **test.dumplingathon.com**: same code, but a separate empty database that's always unfrozen. Nothing there touches the real game.
1. **Supabase:** New project (free tier allows 2), e.g. "dumplingathon-test". Wait until it's ready.
2. **Admin user:** in the test project, Authentication → Users → Add user → `admin@dumplingathon.com`, any password, tick **Auto Confirm**. Then under Sign In / Providers, turn **off** "Allow new users to sign up".
3. **Database:** with the **test** project's SQL Editor open:
   ```bash
   scripts/test-db-sql.sh | iconv -f utf-8 -t utf-16le | clip.exe
   ```
   Paste → Run. The last line should say `test database ready | 1 | 64`.
   Re-running it later **resets** the test site to empty. If you paste it into the real project by mistake, it stops with "STOP: this looks like the REAL Dumplingathon database" and changes nothing.
4. **Git branch:**
   ```bash
   git switch -c test && git push -u origin test && git switch main
   ```
5. **Vercel → project → Settings → Environment Variables:** add these 3 for **Preview** only, branch `test`:
   - `VITE_SUPABASE_URL` = the test project's URL (Settings → API, origin only)
   - `VITE_SUPABASE_ANON_KEY` = the test project's publishable key
   - `VITE_SITE_LABEL` = `TEST`
   Make sure the **Production** values still point to the real project.
6. **Vercel → Settings → Domains:** add `test.dumplingathon.com` and choose **Git branch: test**. Add the DNS record Vercel shows, where you bought the domain.
7. Redeploy the `test` branch (Deployments → … → Redeploy). Open test.dumplingathon.com: you should see the purple 🧪 TEST SITE banner.

**Day to day:** put changes on `test` first (`git switch test && git merge main`, or commit there), push, and try them at test.dumplingathon.com. When they're good, merge into `main` and push to go live. **Migrations:** run each new one on the test project first, then on the real one.

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | Countdown kept | After running 008, Home shows the same countdown as before |
| 2 | Live for | Admin → "Live now for…" 0 d 0 h 2 m → players can log; after 2 min the page flips to frozen by itself |
| 3 | Window | Start = 2 min from now, End = 4 min → frozen, then live, then "🏁 The Dumplingathon is over" |
| 4 | End before start | Save stays disabled with "The end must be after the start." |
| 5 | Freeze/Live | "Freeze now" freezes immediately and the summary says "Frozen until you change it." |
| 6 | Markdown | Home text `**hi**` shows bold. The preview updates while typing; links open in a new tab |
| 7 | Challenge md | A challenge with `*italics*` looks right on the bingo grid and doesn't break the layout |
| 8 | Favicon | iPhone Safari tab and "Add to Home Screen" show the 🥟 |
| 9 | Seal + corners | Home shows the seal with gold lattice corners on the card |
| 10 | Preview | Paste the link in a group chat → the seal image and "Winni's Dumplingathon 🥟" |
| 11 | Test site | test.dumplingathon.com has the purple banner and its data doesn't appear on the real site |
