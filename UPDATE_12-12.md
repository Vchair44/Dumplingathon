# Update: dumpling total, ranks, bingo pins, admin device lock

## What's new
- **Running total** next to the title on every page: "1,234 eaten". It counts everyone's dumplings, updates live, and skips denied entries.
- **Dumpling rank:** each dumpling eaten is +1. Every feed post shows the player's rank bar (🥟27) next to their name. The bar is full at **max(30, the leader's count)**.
- **Person's feed:** tap a player's name or avatar in the feed, or their row in the 🥟 leaderboard, to see only their posts with a big rank bar on top. "← everyone" goes back.
- **Bingo location pins:** when marking a square, **📍 Drop a pin here** grabs your location and looks up a readable address. The address shows on the square, in the Feed and on the board viewer, and tapping it opens Google Maps. It's optional.
- **Admin device lock** (Admin → Home → 🔐 Devices). See below.

## Admin device lock: how it works
- The first time a browser opens `/admin` and signs in, it gets a **random device key** saved in that browser. The database keeps only a hash of it. It isn't fingerprinting, and player pages never get a key.
- While **enrollment is open** (the starting state), every device that signs in with the password is **approved automatically**.
- Once all six devices are in (your laptop and phone, Winni's laptop and phone, your brother's laptop and phone), tap **🔒 Lock enrollment** (tap twice). From then on:
  - A new device with the right password sees **"This device isn't approved"** and an 8-character code.
  - Any approved device can **Approve** it in the Devices list (match the code), or **remove** devices.
  - The database enforces this, not just the page. Moderation, settings, challenges, PIN resets and the freeze bypass all refuse requests from unapproved devices.
- **Gotchas:**
  - **Each browser is its own device.** Chrome and Safari on one laptop count as 2. Use the same browser each time.
  - **Clearing site data, or using a private window,** creates a new device, which then needs approval.
  - **Rename devices** in the list (e.g. "Winni phone") so you can tell them apart.
- **Locked out entirely?** In Supabase → SQL Editor:
  ```sql
  update public.app_settings set admin_enrollment_open = true;
  ```
  Then sign in at `/admin` again and lock again afterward.

## Setup (about 10 min)
### 1. Copy in the new code (WSL)
```bash
rm -rf /tmp/dump-new && mkdir /tmp/dump-new
unzip -q /mnt/c/Users/vmcdf/Downloads/dumplingathon-v6.zip -d /tmp/dump-new
cd ~/dumplingathon
cp -r /tmp/dump-new/dumplingathon/src/.      src/
cp -r /tmp/dump-new/dumplingathon/supabase/. supabase/
cp /tmp/dump-new/dumplingathon/UPDATE_12-12.md .
npm run build        # should end with "built in …"
```

### 2. Run the migration, then push right away
```bash
iconv -f utf-8 -t utf-16le supabase/migrations/006_totals_bingo_pin_admin_devices.sql | clip.exe
```
In the Supabase SQL Editor, paste and click **Run**. It's non-destructive and safe to re-run. Then:
```bash
git add -A && git commit -m "Total, ranks, bingo pins, admin device lock" && git push
```
⚠️ Push straight after running the migration. Until the new code is live (about a minute), the old admin page can't moderate, because it doesn't send a device key, and marking bingo squares fails on the old site.

### 3. Enroll your devices
Open `dumplingathon.com/admin` on each of the six devices, sign in with the password, and check that it opens normally. On one of them, go to **Home → 🔐 Devices**, rename each device, then tap **🔒 Lock enrollment** twice.

## Checks
| # | Check | Pass if |
|---|---|---|
| 1 | Total | The header pill matches the sum of the leaderboard. Denying an entry lowers it within ~2 s |
| 2 | Ranks | Feed posts show a rank bar. The leader's bar is full once they pass 30 |
| 3 | Person's feed | Tap a name → "<name>'s feed", big rank bar, only their posts |
| 4 | Bingo pin | Mark a square with 📍 → address shows on the square and in the Feed; tap → map |
| 5 | Enrollment | While open, a new device signs in and works straight away |
| 6 | Lock | After locking, a private window + password → "This device isn't approved" + code |
| 7 | Approve | Approve that code from an approved device → "Check again" opens the admin page |
| 8 | Remove | Remove a device → it gets "isn't approved" on its next action/reload |

## Invariants (tested against Postgres 16)
- **T1:** the total = the sum of counted dumplings (same rules as the leaderboard).
- **P1:** a bingo pin has both lat and lng (or neither), plus an optional address of up to 200 characters.
- **D1:** admin = admin account **and** an approved, not-removed device (checked on every request via the device-key hash).
- **D2:** new devices are auto-approved only while enrollment is open; otherwise they're pending until approved.
- **D3:** every admin power goes through this one check.
