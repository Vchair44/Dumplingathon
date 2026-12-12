// Site settings + freeze state.
//
//   S2 (client mirror): live = (flip_at passed) ? frozen : !frozen, evaluated
//   on the SERVER's clock: we estimate offset = server_now - phone_now on each
//   load, so a phone whose clock is off still counts down correctly. The
//   server re-checks every write (S3), so this only drives what's displayed.

import { useCallback, useEffect, useState } from 'react';
import { debugLog } from './debug';
import { useLiveRefresh, type LiveStatus } from './live';
import { supabase } from './supabase';

export interface AppSettings {
  home_blurb: string;
  dumpling_rules: string[];
  frozen: boolean;
  flip_at: string | null;
  updated_at: string;
  admin_enrollment_open?: boolean;
}

export interface AppState {
  settings: AppSettings | null; // null while loading
  live: boolean;                // false while loading (fail closed)
  serverNow: () => number;      // ms, corrected for phone clock drift
  status: LiveStatus;
  reload: () => Promise<void>;
}

export function computeLive(s: AppSettings, nowMs: number): boolean {
  const flipped = s.flip_at !== null && nowMs >= Date.parse(s.flip_at);
  return flipped ? s.frozen : !s.frozen;
}

export function useAppState(): AppState {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [offset, setOffset] = useState(0);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    if (!supabase) return;
    const t0 = Date.now();
    const { data, error } = await supabase.rpc('get_app_state');
    const t1 = Date.now();
    if (error) throw new Error(error.message);
    const d = data as AppSettings & { server_now: string; live: boolean };
    const off = Date.parse(d.server_now) - (t0 + t1) / 2;
    setOffset(off);
    setSettings({
      home_blurb: d.home_blurb, dumpling_rules: d.dumpling_rules ?? [],
      frozen: d.frozen, flip_at: d.flip_at, updated_at: d.updated_at, admin_enrollment_open: d.admin_enrollment_open,
    });
    debugLog('app_state', { live: d.live, frozen: d.frozen, flip_at: d.flip_at, clockOffsetMs: Math.round(off) });
  }, []);

  const status = useLiveRefresh(load, 'appstate', ['app_settings']);
  const serverNow = useCallback(() => Date.now() + offset, [offset]);

  // Re-render exactly when the timer passes, then confirm with the server.
  useEffect(() => {
    if (!settings?.flip_at) return;
    const ms = Date.parse(settings.flip_at) - serverNow();
    if (ms < 0) return;
    const id = setTimeout(() => {
      setTick((t) => t + 1);
      setTimeout(() => void load().catch(() => {}), 1500);
    }, Math.min(ms + 50, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [settings?.flip_at, serverNow, load]);

  return {
    settings,
    live: settings ? computeLive(settings, serverNow()) : false,
    serverNow,
    status,
    reload: load,
  };
}

/** "2d 03:04:05" style. */
export function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return d > 0 ? `${d}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
