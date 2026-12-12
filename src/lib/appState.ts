// Site settings + freeze state.
//
//   S2' (client mirror of game_is_live, migration 008):
//     live = !frozen && (open_at unset or passed) && (close_at unset or not yet reached)
//   evaluated on the SERVER's clock: we estimate offset = server_now - phone_now on each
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
  open_at: string | null;  // window start (null = no start limit)
  close_at: string | null; // window end (null = open-ended)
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
  if (s.frozen) return false;
  if (s.open_at && nowMs < Date.parse(s.open_at)) return false;
  if (s.close_at && nowMs >= Date.parse(s.close_at)) return false;
  return true;
}

/** The next scheduled change, if any: the game opens at open_at, then closes at close_at. */
export function nextChange(s: AppSettings, nowMs: number): { at: string; kind: 'open' | 'close' } | null {
  if (s.frozen) return null;
  if (s.open_at && nowMs < Date.parse(s.open_at)) return { at: s.open_at, kind: 'open' };
  if (s.close_at && nowMs < Date.parse(s.close_at)) return { at: s.close_at, kind: 'close' };
  return null;
}

export function useAppState(): AppState {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(0);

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
      frozen: d.frozen, open_at: d.open_at ?? null, close_at: d.close_at ?? null, updated_at: d.updated_at, admin_enrollment_open: d.admin_enrollment_open,
    });
    debugLog('app_state', { live: d.live, frozen: d.frozen, open_at: d.open_at, close_at: d.close_at, clockOffsetMs: Math.round(off) });
  }, []);

  const status = useLiveRefresh(load, 'appstate', ['app_settings']);
  const serverNow = useCallback(() => Date.now() + offset, [offset]);

  // Re-render exactly when the next change (open or close) passes, then confirm with the server.
  // `tick` is a dependency so that after the open fires, the close gets scheduled.
  const next = settings ? nextChange(settings, serverNow()) : null;
  const nextAt = next?.at ?? null;
  const nextKind = next?.kind ?? null;
  useEffect(() => {
    if (!nextAt) return;
    const ms = Date.parse(nextAt) - serverNow();
    if (ms < 0) return;
    const id = setTimeout(() => {
      debugLog('app_state.window_change', { kind: nextKind, at: nextAt });
      setTick((t) => t + 1);
      setTimeout(() => void load().catch(() => {}), 1500);
    }, Math.min(ms + 50, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [nextAt, nextKind, tick, serverNow, load]);

  return {
    settings,
    live: settings ? computeLive(settings, serverNow()) : false,
    serverNow,
    status,
    reload: load,
  };
}

/** The window has closed (not a manual freeze): the game is over until the hosts reopen it. */
export function gameOver(app: AppState): boolean {
  const s = app.settings;
  return !!s && !s.frozen && !!s.close_at && app.serverNow() >= Date.parse(s.close_at);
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
