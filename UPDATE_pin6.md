# Update: PINs are 6–12 digits (old 4-digit PINs upgrade on next use)

## What changes
- New accounts, legacy claims, admin resets and PIN changes need **6–12 digits** (enforced in Postgres).
- Old 4-digit PINs still **sign in**. Every player who had a PIN before 012 is marked `pin_short`.
- A signed-in player with a short PIN (including people already signed in on their phone) sees a
  **blocking "🔒 Pick a new PIN" sheet**: new PIN + confirm, or "Not you? Sign out". Until they pick one, the server
  rejects their posts/bingo/rename with "Please choose a new PIN of 6 or more digits." Reading the site still works.
- Account sheet gains **Change PIN**. Admin "reset PIN" asks for 6–12 digits.

## Setup (order: push first, then the SQL, back to back)
1. Push the code (Vercel deploys in ~1 min). The new client works against the old DB: 4-digit sign-in works,
   the PIN check is skipped. Only brand-new sign-ups fail until step 2 ("PIN must be exactly 4 digits").
2. Test project first if you use it, then prod: run `supabase/migrations/012_pin_min6.sql`
   (`iconv -f utf-8 -t utf-16le supabase/migrations/012_pin_min6.sql | clip.exe`). Safe to run twice.
   (The other order also works, but then short-PIN players can't post until the deploy finishes.)
3. Tell players: "PINs are now 6+ digits; the site will ask you to pick a new one."

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | SQL: `select count(*) filter (where pin_short) short, count(*) total from player_secrets;` | short = everyone who had a PIN before 012 |
| 2 | Phone already signed in with a 4-digit PIN: reload | "🔒 Pick a new PIN" sheet; can't dismiss it |
| 3 | Type 5 digits, or two different PINs | Save stays disabled ("don't match yet" for a mismatch) |
| 4 | Save a 6-digit PIN | Sheet closes, still signed in, posting works |
| 5 | Other device: sign in with the OLD 4-digit PIN | "Wrong PIN" |
| 6 | Sign in with the new PIN | Works, no sheet |
| 7 | New nickname with a 4-digit PIN | "New PINs need 6–12 digits", Create disabled |
| 8 | Admin → Players → reset PIN with 4 digits | Error "PIN must be 6–12 digits." |
| 9 | Account sheet → Change PIN | Works; old PIN no longer signs in |
