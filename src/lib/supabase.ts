import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null when .env is missing; the UI shows configError instead of crashing. */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;

export const configError: string | null = supabase
  ? null
  : 'Supabase is not configured. Copy .env.example to .env.local, fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then restart `npm run dev`.';

export const supabaseHost: string | null = url ? new URL(url).host : null;
