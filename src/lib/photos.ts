// Photo pipeline: decode → downscale → JPEG → upload to photos/<player_id>/<uuid>.jpg
//
// Invariants:
//   F1. Only JPEG ≤ ~700 KB ever leaves the phone (bucket hard cap is 2 MB).
//   F2. Uploads never overwrite (upsert: false + fresh uuid per pick).
//   F3. The number of in-flight uploads is tracked globally; the form cannot
//       submit while it's > 0, so a submission never references a photo that
//       hasn't finished uploading. (The DB re-checks any given photo_path: I6.)

import { debugLog } from './debug';
import { uuid } from './player';
import { PHOTO_BUCKET, supabase } from './supabase';

const MAX_SIDE = 1600;
const TARGET_BYTES = 700_000;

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

export async function compressImage(file: File): Promise<Blob> {
  const t0 = performance.now();
  const { src, w, h, close } = await decode(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.drawImage(src, 0, 0, cw, ch);

    let q = 0.8;
    let blob = await toJpeg(canvas, q);
    while (blob.size > TARGET_BYTES && q > 0.45) {
      q -= 0.15;
      blob = await toJpeg(canvas, q);
    }
    debugLog('photo.compressed', {
      in: { type: file.type, kb: Math.round(file.size / 1024), w, h },
      out: { kb: Math.round(blob.size / 1024), w: cw, h: ch, q: +q.toFixed(2) },
      ms: Math.round(performance.now() - t0),
    });
    return blob;
  } finally {
    close();
  }
}

/** Compress + upload. Returns the storage path to put in photo_path. */
export async function uploadPhoto(file: File, playerId: string): Promise<{ path: string; blob: Blob }> {
  if (!supabase) throw new Error('Supabase not configured');
  bump(+1);
  try {
    const blob = await compressImage(file);
    const path = `${playerId}/${uuid()}.jpg`;
    const t0 = performance.now();
    const { error } = await supabase.storage
      .from(PHOTO_BUCKET)
      .upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    const ms = Math.round(performance.now() - t0);
    if (error) {
      debugLog('photo.upload.error', { path, ms, message: error.message });
      throw new Error(`Photo upload failed: ${error.message}`);
    }
    debugLog('photo.upload.ok', { path, ms, kb: Math.round(blob.size / 1024) });
    return { path, blob };
  } finally {
    bump(-1);
  }
}
