// Photo pipeline: decode → downscale → JPEG → upload to photos/<player_id>/<uuid>.jpg
// plus a small thumbnail at photos/<player_id>/<uuid>_t.jpg (T1, see thumbPath).
//
// Invariants:
//   F1. Only JPEG ≤ ~700 KB ever leaves the phone (bucket hard cap is 2 MB).
//   F2. Uploads never overwrite (upsert: false + fresh uuid per pick).
//   F3. The number of in-flight uploads is tracked globally; the form cannot
//       submit while it's > 0, so a submission never references a photo that
//       hasn't finished uploading. (The DB re-checks any given photo_path: I6.)
//       The thumbnail upload is inside the same in-flight window.
//   T2. The thumbnail is best-effort: if it fails, the photo still counts and
//       <Photo> falls back to the full image. Only the full upload can fail a pick.

import { debugLog } from './debug';
import { uuid } from './player';
import { PHOTO_BUCKET, supabase, thumbPath } from './supabase';

const MAX_SIDE = 1600;
const TARGET_BYTES = 700_000;
// Feed photos are ≤ ~360 CSS px wide × 260 tall; 640px stays sharp at 2× and is ~10× smaller.
const THUMB_SIDE = 640;
const THUMB_QUALITY = 0.7;

// ---- in-flight tracking (F3) ----
let inFlight = 0;
const listeners = new Set<() => void>();
const bump = (d: number) => { inFlight += d; listeners.forEach((l) => l()); };
export const subscribeUploads = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getUploadsInFlight = () => inFlight;

async function decode(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch {
    // Fallback for browsers without createImageBitmap options support.
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.src = objUrl;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(objUrl);
      throw new Error("Couldn't read that image. Try a JPEG/PNG, or take the photo with the camera option.");
    }
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(objUrl) };
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), 'image/jpeg', quality),
  );
}

function drawScaled(src: CanvasImageSource, w: number, h: number, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Full-size (≤1600px, ≤~700 KB) and thumbnail (≤640px) JPEGs from one decode. */
export async function compressImage(file: File): Promise<{ full: Blob; thumb: Blob }> {
  const t0 = performance.now();
  const { src, w, h, close } = await decode(file);
  try {
    const canvas = drawScaled(src, w, h, MAX_SIDE);
    let q = 0.8;
    let full = await toJpeg(canvas, q);
    while (full.size > TARGET_BYTES && q > 0.45) {
      q -= 0.15;
      full = await toJpeg(canvas, q);
    }
    // Thumb from the already-downscaled canvas (cheaper than the original on phones).
    const tc = drawScaled(canvas, canvas.width, canvas.height, THUMB_SIDE);
    const thumb = await toJpeg(tc, THUMB_QUALITY);
    debugLog('photo.compressed', {
      in: { type: file.type, kb: Math.round(file.size / 1024), w, h },
      out: { kb: Math.round(full.size / 1024), w: canvas.width, h: canvas.height, q: +q.toFixed(2) },
      thumb: { kb: Math.round(thumb.size / 1024), w: tc.width, h: tc.height },
      ms: Math.round(performance.now() - t0),
    });
    return { full, thumb };
  } finally {
    close();
  }
}

async function put(path: string, blob: Blob): Promise<{ ms: number; error: string | null }> {
  const t0 = performance.now();
  try {
    const { error } = await supabase!.storage
      .from(PHOTO_BUCKET)
      .upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    return { ms: Math.round(performance.now() - t0), error: error?.message ?? null };
  } catch (e) {
    return { ms: Math.round(performance.now() - t0), error: (e as Error).message || 'network error' };
  }
}

/** Compress + upload full and thumbnail in parallel. Returns the storage path to put in photo_path. */
export async function uploadPhoto(file: File, playerId: string): Promise<{ path: string; blob: Blob }> {
  if (!supabase) throw new Error('Supabase not configured');
  bump(+1);
  try {
    const { full, thumb } = await compressImage(file);
    const path = `${playerId}/${uuid()}.jpg`;
    const tPath = thumbPath(path);
    const [f, t] = await Promise.all([put(path, full), put(tPath, thumb)]);
    if (t.error) debugLog('photo.thumb.error', { path: tPath, ms: t.ms, message: t.error }); // T2: not fatal
    else debugLog('photo.thumb.ok', { path: tPath, ms: t.ms, kb: Math.round(thumb.size / 1024) });
    if (f.error) {
      debugLog('photo.upload.error', { path, ms: f.ms, message: f.error });
      throw new Error(`Photo upload failed: ${f.error}`);
    }
    debugLog('photo.upload.ok', { path, ms: f.ms, kb: Math.round(full.size / 1024) });
    return { path, blob: thumb };
  } finally {
    bump(-1);
  }
}
