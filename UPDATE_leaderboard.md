# Update: Leaderboard tab, smaller text

## What's new
- **The "📰 Feed" tab is now "🏆 Leaderboard".** The link is still `#board`, so old links keep working. The feed is still on this tab, below the leaderboards. (The admin page's own "📰 Feed" tab keeps its name.)
- **Smaller text everywhere:** the whole site is about 10% smaller (body text 16px → 14.4px). Text boxes stay at 16px so iPhones don't zoom in when you tap one. Tabs and the toggle buttons are still at least 40px tall.
- **Two leaderboards side by side:** 🥟 Dumplings and 🎯 Bingo sit next to each other, even on a phone. Each shows only the **top 3**. Long nicknames are cut off with "…".
  - Dumplings (collapsed) ranks by total eaten. Bingo (collapsed) shows "N bingos", or "x/16" squares when there's no bingo yet, or "⬛ 16/16" for a blackout.
- **Tap a leaderboard to expand it** ("▸ more"). It goes full width and lists **every player**:
  - 🥟 **Dumplings:** Eaten, Unique, Visits columns, plus the **Most eaten / Most unique** switch (that switch now lives here, not on the small card). Tapping a player shows their posts and scrolls down to them.
  - 🎯 **Bingo:** Bingos and Squares columns, with the first-bingo time and blackout time under each name. Tapping a player opens their board.
  - **"▾ less"** collapses it. Only one leaderboard is open at a time: tapping the other card switches. The other card stays below it as a top 3.
- The live/offline dot moved next to the "Feed" heading.
- Debug (`?debug=1`): new events `lb.expand`, `lb.collapse` (`{ board, was }`) and `lb.person`.

No database change.

## Setup (about 2 min)
```bash
cd ~/dumplingathon
npm run build        # should end with "built in …"
git push             # Vercel deploys in about a minute
```

## Checks (on a phone)
| # | Check | Pass if |
|---|---|---|
| 1 | Tab name | The 4th tab says "🏆 Leaderboard", fits on one line, and opens the leaderboards + feed |
| 2 | Old link | `dumplingathon.com/#board` still opens the Leaderboard tab |
| 3 | Text size | Text is a bit smaller everywhere. Tapping a text box (Log tab, search) does **not** zoom the page |
| 4 | Side by side | Dumplings and Bingo cards sit next to each other, each with at most 3 rows and 🥇🥈🥉 |
| 5 | Long names | A long nickname ends in "…" and doesn't push the score off the card |
| 6 | Expand dumplings | Tap the Dumplings card → full width, everyone listed with Eaten / Unique / Visits; "Most unique" re-sorts |
| 7 | Player posts | In the expanded Dumplings list, tap a player → the page scrolls to "<name>'s feed" |
| 8 | Expand bingo | Tap the Bingo card → everyone with Bingos / Squares and the 1st-bingo / blackout times; tap a player → their board |
| 9 | One at a time | With one open, tap the other card → it opens and the first one goes back to top 3 |
| 10 | Collapse | "▾ less" → both cards are side by side again |
| 11 | Live | Log a dumpling on another phone → the cards update within a few seconds (expanded or not) |
| 12 | Denied | Deny an entry in /admin → that player's numbers drop on both the small card and the expanded list |
