# 🏠 Home page, freeze switch and /admin

## What's new
**For players**
- **🏠 Home tab**, the page people land on at `dumplingathon.com`. It shows whether the game is live, a big countdown when a timer is set, your info text, and the dumpling rules. Share this link before the game starts.
- **While frozen**, people can browse Home, Ranks and Bingo standings. Logging dumplings, dealing bingo boards and marking squares are blocked, and those tabs show "❄️ The game isn't open right now" with the countdown. The server enforces this too, so it can't be bypassed.
- The rules also appear (collapsed) at the top of the Log tab.

**For hosts: `dumplingathon.com/admin`**, with password-only sign-in and four sections:
| Section | What it does |
|---|---|
| 🏠 **Home** | **Go live now / Freeze now** buttons. **Timer**: choose what happens when it ends (go live or freeze), then either a **countdown** (days/hours/minutes from now) or a **specific date and time**. Edit the Home page text. |
| 📰 **Feed** | Every dumpling submission with **Approved / Denied** toggles, for a whole visit or a single dumpling. Denying is reversible. |
| 🎯 **Bingo** | **Editable challenge list**: edit text, turn challenges on or off, add new ones. Below it, each player's board with Approved/Denied toggles per square or per board. |
| 🥟 **Submission** | **Editable rule list**: edit, reorder (↑↓), delete, add. |

Every change shows up on players' phones within a couple of seconds.

**How the timer works:** "Go live at 6 PM" freezes the game until 6 PM, then opens it automatically. "Freeze in 14 days" keeps it live, then closes it automatically at the end. The **server's clock** decides when the timer ends, so a phone with the wrong time can't open the game early. Pressing Go live now or Freeze now cancels any timer.

## Setup (about 10 min)

### 1. Copy in the new code (WSL)
```bash
rm -rf /tmp/dump-new && mkdir /tmp/dump-new
unzip -q /mnt/c/Users/vmcdf/Downloads/dumplingathon-admin.zip -d /tmp/dump-new
cp -r /tmp/dump-new/dumplingathon/src/.      ~/dumplingathon/src/
cp -r /tmp/dump-new/dumplingathon/supabase/. ~/dumplingathon/supabase/
cp /tmp/dump-new/dumplingathon/vercel.json /tmp/dump-new/dumplingathon/ADMIN.md ~/dumplingathon/
cd ~/dumplingathon && git status    # vercel.json must be listed: it makes /admin work on Vercel
```

### 2. Run the migration
```bash
iconv -f utf-8 -t utf-16le supabase/migrations/004_admin_freeze.sql | clip.exe
```
In the Supabase SQL Editor, paste and click **Run**. It's non-destructive and safe to re-run.

⚠️ **The site starts FROZEN** after this migration. That's intended, so you can share the link before the game. To keep testing, open `/admin` and press **Go live now**.

### 3. Create the shared host login
1. In Supabase, go to **Authentication → Users → Add user → Create new user**.
   - Email: `admin@dumplingathon.com` (it doesn't need to be a real inbox)
   - Password: your chosen password
   - Tick **Auto Confirm User**
2. In the SQL Editor:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'admin@dumplingathon.com'
   on conflict do nothing;
   ```
3. Make sure **Authentication → Sign In / Providers → Allow new users to sign up** is **off**.

The password is stored only in Supabase, never in the code or on GitHub. Anyone who knows it gets full admin access, so share it only with Winni. To change it, go to Authentication → Users → the admin user → reset password. The login screen asks only for this password: it always signs in as admin@dumplingathon.com (personal admin accounts can no longer sign in from the page).

### 4. Test, then deploy
```bash
npm run dev     # http://localhost:5173/  and  http://localhost:5173/admin
git add -A && git commit -m "Home, freeze timer, admin" && git push
```

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | Frozen by default | Home says "not open yet". Log and Bingo show the frozen notice. Ranks still loads |
| 2 | `/admin` loads | `dumplingathon.com/admin` shows "Host sign in" with only a password box (not a 404) |
| 3 | Login | A wrong password shows "Wrong password." The right one opens the Home section |
| 4 | Go live / freeze | On a second phone, the Log form appears or disappears within about 2 s of pressing the button |
| 5 | Countdown timer | Set "Go live" in 0d 0h 2m. Players see "Game opens in 00:01:59…". At zero the form appears with no reload |
| 6 | Date timer | Set "Freeze" at a specific time. Players see "Game closes in …", and it freezes at that time |
| 7 | Server enforcement | While frozen, submitting from a tab opened before the freeze fails with "The game is frozen right now" |
| 8 | Text and rules | Edit the Home text and rules. Both update on players' Home tab live |
| 9 | Challenges | Edit a challenge's text. A dealt board shows the new text. Add #35, and the count goes up |
| 10 | Deny | Deny an entry in Feed. It leaves the Ranks feed and totals. Approve it again and it's restored |

## Invariants (tested against Postgres 16)
- **S1:** there's exactly one settings row.
- **S2:** live = (timer passed) ? frozen : not frozen, using the server's clock.
- **S3:** while frozen, no player write succeeds (submissions, dealing boards, marking or unmarking squares). Database triggers enforce this on the tables themselves. Admins are exempt so they can moderate. Reads are never blocked.
- **S4:** only admins can edit settings and challenges. Challenge numbers can't be changed or deleted, because dealt boards refer to them.
