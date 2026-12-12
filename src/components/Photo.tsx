import { useState } from 'react';
import { debugLog } from '../lib/debug';
import { photoUrl, thumbUrl } from '../lib/supabase';

/**
 * Shows a stored photo by its THUMBNAIL (T1), wrapped in a link to the full image.
 * If the thumbnail is missing (photos from before thumbnails, or a failed thumb
 * upload, T2), it falls back to the full image once. Bandwidth: the feed downloads
 * ~30–60 KB per photo; the full ~500 KB only when someone taps.
 *
 * blur (B1): the owner marked the photo as "blur it". It renders blurred behind a
 * "tap to view" cover; the first tap only reveals (never navigates), later taps
 * behave normally. A courtesy for a family audience, not access control.
 */
export function Photo({ path, className, link = true, blur = false }: {
  path: string; className?: string; link?: boolean; blur?: boolean;
}) {
  const full = photoUrl(path);
  const thumb = thumbUrl(path);
  const [failed, setFailed] = useState<string | null>(null);    // path whose thumb 404'd
  const [revealed, setRevealed] = useState<string | null>(null); // path the viewer un-blurred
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
  if (blur && revealed !== path) return <BlurCover onReveal={() => { debugLog('photo.reveal', { path }); setRevealed(path); }}>{img}</BlurCover>;
  return link ? <a href={full} target="_blank" rel="noreferrer">{img}</a> : img;
}

/** Blurred wrapper with a "tap to view" label. Shared by <Photo> and local previews. */
export function BlurCover({ children, onReveal }: { children: React.ReactNode; onReveal?: () => void }) {
  return (
    <button type="button" className="photo-blur" aria-label="Blurred photo: tap to view"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onReveal?.(); }}>
      {children}
      <span className="reveal" aria-hidden><span>🙈</span><small>Tap to view</small></span>
    </button>
  );
}
