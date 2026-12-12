-- =====================================================================
-- 007: photo thumbnails (bandwidth)
--
-- The client now uploads, next to every photo <player>/<uuid>.jpg, a small
-- thumbnail <player>/<uuid>_t.jpg (≤640px, ~30–60 KB). Feeds show the thumbnail;
-- the full image loads only on tap. This migration only widens the storage
-- upload policy so the "_t" name is allowed. No table or data changes.
--
-- Invariants:
--   I7  (kept)  Storage is insert-only (no update/delete policy), bucket 'photos',
--               names are <uuid>/<uuid>.jpg, now also <uuid>/<uuid>_t.jpg.
--   T1  DB rows never reference a thumbnail: the photo_path CHECK constraints
--       (002: '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$') reject "_t", unchanged here.
--   T2  Thumbnails are best-effort; a missing thumb is never an error (the
--       client falls back to the full image).
--
-- Non-destructive and safe to re-run. Order vs. the code push doesn't matter:
--   new code + old policy → thumb uploads are refused, feed shows full images (as today);
--   old code + new policy → nothing uses the new name.
-- =====================================================================

drop policy if exists "photos: upload" on storage.objects;

create policy "photos: upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'photos'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(_t)?\.jpg$'
  );
