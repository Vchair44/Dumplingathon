# Update: comments + emoji reactions on posts

## What changes
- Every feed post (🥟 dumpling posts and 🎯/👑 bingo posts) gets a **reaction row**: ❤️ 😋 🔥 🥟 😂.
  Tap to add yours (highlighted), tap again to take it back. Counts show next to each emoji.
- **Comments** under every post: the newest one shows, with **"View all N comments"** to expand (oldest first)
  and "Show less" to collapse. Type in "Add a comment…" and tap **Post**. Plain text, 300 characters max,
  family-friendly filter applies. Signed-in players only; you can comment on your own posts too.
- **Delete your own comment:** tap "delete", then "tap again". It disappears for everyone (the row is kept in the DB).
- **Hosts:** in Admin → 📰 Feed, every comment has ✗ Deny / ✓ Approve. Denied comments vanish for players and
  show crossed out for admins. Admins can't comment or react from /admin.
- While the game is frozen, commenting and reacting are blocked like every other player action.

## Setup (order matters)
1. Test project first, then prod: run `supabase/migrations/015_comments_reactions.sql`
   (`iconv -f utf-8 -t utf-16le supabase/migrations/015_comments_reactions.sql | clip.exe`). Safe to run twice.
   Needs 009 and 012. Independent of 014 (but this code needs 014 too: run 014 first).
2. Then push the code (the feed reads `post_comments` / `post_reactions`; before 015 it would show "Couldn't load").

## Checks (on phones)
| # | Do | Expect |
|---|----|--------|
| 1 | Feed, any post | Reaction row ❤️ 😋 🔥 🥟 😂 and an "Add a comment…" box |
| 2 | Tap 😋 | Highlighted, count 1; on another phone the count updates within seconds |
| 3 | Tap 😋 again | Un-highlighted, count gone |
| 4 | Comment "yum" on someone's post | Shows under the post with your name |
| 5 | Add 2 more comments | Only the newest shows + "View all 3 comments"; tap it → all 3, oldest first |
| 6 | "delete" on your comment, then "tap again" | Gone (on every phone) |
| 7 | Comment with a banned word | "Please keep it family friendly…" |
| 8 | Admin → Feed → ✗ Deny a comment | Crossed out for admin; gone for players; ✓ Approve brings it back |
| 9 | Freeze the game, try to comment | "The game is frozen right now…" |
| 10 | 320px phone | Reactions wrap neatly; comment box and Post button fit |
