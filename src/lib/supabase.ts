import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { debugLog } from './debug';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

// Invariant: the client gets only scheme://host. supabase-js appends /rest/v1 etc. itself.
let url: string | undefined;
if (rawUrl) {
  try {
    url = new URL(rawUrl).origin;
    if (url !== rawUrl.replace(/\/+$/, '')) {
      debugLog('config.url_normalized', { from: rawUrl, to: url });
      console.warn(`VITE_SUPABASE_URL had a path; using ${url}`);
    }
  } catch {
    url = undefined;
  }
}

// D1: on /admin only, this browser gets a random device key (kept in localStorage)
// that is sent as x-admin-device on every request. The server stores only its
// SHA-256 hash. Player pages never create or send one.
export const ADMIN_DEVICE_KEY: string | null = (() => {
  if (window.location.pathname.replace(/\/+$/, '') !== '/admin') return null;
  try {
    let k = localStorage.getItem('dumplingathon.adminDevice');
    if (!k) {
      const b = crypto.getRandomValues(new Uint8Array(32));
      k = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('dumplingathon.adminDevice', k);
    }
    return k;
  } catch {
    return null; // storage blocked (private mode): this device can't be approved
  }
})();

/** null when env is missing/invalid; the UI shows configError instead of crashing. */
export const supabase: SupabaseClient | null = url && key
  ? createClient(url, key, ADMIN_DEVICE_KEY ? { global: { headers: { 'x-admin-device': ADMIN_DEVICE_KEY } } } : undefined)
  : null;

export const configError: string | null = supabase
  ? null
  : 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (.env.local locally, Environment Variables on Vercel), then restart/redeploy.';

export const supabaseHost: string | null = url ? new URL(url).host : null;

export const PHOTO_BUCKET = 'photos';

// E1: non-production deployments (the test site) set VITE_SITE_LABEL, e.g. "TEST".
// The page then shows a banner and prefixes the tab title, so nobody mistakes it for the real game.
// Production leaves it unset. It's baked in at build time like the other VITE_ vars.
export const SITE_LABEL: string | null = (import.meta.env.VITE_SITE_LABEL as string | undefined)?.trim() || null;

export function photoUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

// T1: every photo <player>/<uuid>.jpg may have a thumbnail <player>/<uuid>_t.jpg
// (≤640px, ~30–60 KB). DB rows only ever reference the full path (the
// photo_path CHECK rejects "_t"); the thumbnail is found by this naming rule.
export function thumbPath(path: string): string {
  return path.replace(/\.jpg$/, '_t.jpg');
}

/** Thumbnail URL. May 404 (older photos, or the thumb upload failed): see <Photo>, which falls back. */
export function thumbUrl(path: string | null | undefined): string | null {
  return path ? photoUrl(thumbPath(path)) : null;
}
