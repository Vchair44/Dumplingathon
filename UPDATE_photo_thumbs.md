# Update: photo thumbnails (bandwidth fix)

## What's new
- Every photo upload now also saves a **small copy** (≤640px, about 30–60 KB) next to the full one (~300–700 KB).
- The Feed, bingo board, board viewer, admin bingo list and the "already uploaded" preview show the **small copy**. **Tapping a photo still opens the full one.**
- Photos uploaded **before** this update have no small copy. They fall back to the full image automatically, so nothing looks broken.
- If uploading the small copy fails, the photo still works (it just shows full size). Only a failed **full** upload blocks a submission, same as before.

**Why:** Supabase free tier allows about 5 GB of photo downloads a month. Rough estimate for the 2 weeks: ~450 photos × ~45 people viewing each once ≈ 20,000 photo loads. At full size that's **~10 GB** (over the limit); with small copies it's **~1 GB**. Phones also cache photos for a year, so re-opening the feed costs nothing.

## How it works (invariants)
- **T1:** The small copy of `photos/<player>/<uuid>.jpg` is `photos/<player>/<uuid>_t.jpg`. Game rows only ever store the full path. The database rejects `_t` paths in `photo_path`, so the small copy can't stand in for the full photo.
- **T2:** Small copies are best-effort. A missing one is never an error.
- **I7 (unchanged):** Storage is still upload-only (no overwrite, no delete), and only `<uuid>/<uuid>.jpg` or `<uuid>/<uuid>_t.jpg` names are accepted.
- **Debug** (`?debug=1`): `photo.compressed` (now includes thumb size and dimensions), `photo.thumb.ok`, `photo.thumb.error`, `photo.thumb.fallback` (an old photo or a missing small copy loaded full size).

## Setup (about 3 min)
### 1. Run migration 007 (either before or after the push; order doesn't matter)
```bash
cd ~/dumplingathon
iconv -f utf-8 -t utf-16le supabase/migrations/007_photo_thumbs.sql | clip.exe
```
Supabase → SQL Editor → paste → **Run**. It only replaces the photo upload rule, changes no data, and is safe to re-run.
- Code live but 007 not run yet: small-copy uploads are refused, and photos show full size as they do today. Nothing breaks.

### 2. Push
```bash
git push
```

## Checks (real phone, prod)
| # | Check | Pass if |
|---|---|---|
| 1 | Upload | Log a dumpling with a photo using `?debug=1`. The debug panel shows `photo.thumb.ok` and `photo.upload.ok`, and `photo.compressed` shows a thumb of ≤640px and under ~80 KB |
| 2 | Storage | Supabase → Storage → photos → your folder contains `<id>.jpg` **and** `<id>_t.jpg` |
| 3 | Feed uses thumbs | On a laptop, open the Feed with DevTools → Network → Img. New photos load `…_t.jpg` (tens of KB) |
| 4 | Tap = full | Tapping a feed photo opens the full `…jpg` (no `_t`) |
| 5 | Old photos | A post from before the update still shows its photo (`photo.thumb.fallback` in debug) |
| 6 | Bingo | Mark a square with a photo. The square sheet and the board viewer show the photo |
| 7 | Denied look | A denied post's photo is still greyed out |
