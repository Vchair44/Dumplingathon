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

/** null when env is missing/invalid; the UI shows configError instead of crashing. */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;

export const configError: string | null = supabase
  ? null
  : 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (.env.local locally, Environment Variables on Vercel), then restart/redeploy.';

export const supabaseHost: string | null = url ? new URL(url).host : null;

export const PHOTO_BUCKET = 'photos';

export function photoUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}
