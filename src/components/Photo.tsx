import { useState } from 'react';
import { debugLog } from '../lib/debug';
import { photoUrl, thumbUrl } from '../lib/supabase';

/**
 * Shows a stored photo by its THUMBNAIL (T1), wrapped in a link to the full image.
 * If the thumbnail is missing (photos from before thumbnails, or a failed thumb
 * upload, T2), it falls back to the full image once. Bandwidth: the feed downloads
 * ~30–60 KB per photo; the full ~500 KB only when someone taps.
 */
export function Photo({ path, className, link = true }: { path: string; className?: string; link?: boolean }) {
  const full = photoUrl(path);
  const thumb = thumbUrl(path);
  const [failed, setFailed] = useState<string | null>(null); // path whose thumb 404'd
  const fellBack = failed === path;
  if (!full) return null;
  const img = (
    <img className={className} src={fellBack ? full : thumb ?? full} alt="" loading="lazy"
      onError={() => {
        if (fellBack) return;
        debugLog('photo.thumb.fallback', { path });
        setFailed(path);
      }} />
  );
  return link ? <a href={full} target="_blank" rel="noreferrer">{img}</a> : img;
}
