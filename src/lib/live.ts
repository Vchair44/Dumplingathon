// Live data: "refetch on any change" instead of patching local state (schema invariant I9).
//
//   L1. load() runs on mount, on every Realtime event (debounced), every
//       POLL_MS as a fallback, and whenever the tab becomes visible again
//       (phones kill websockets when the screen sleeps).
//   L2. Displayed data is always the result of one complete query, so it can
//       be stale for a moment but never inconsistent.

import { useEffect, useRef, useState } from 'react';
import { debugLog } from './debug';
import { uuid } from './player';
import { supabase } from './supabase';

const DEBOUNCE_MS = 400;
const POLL_MS = 30_000;
const DEFAULT_TABLES = ['restaurant_visits', 'dumpling_entries'];

export type LiveStatus = 'connecting' | 'live' | 'offline';

export function useLiveRefresh(load: () => Promise<void>, label: string, tables: string[] = DEFAULT_TABLES): LiveStatus {
  const tablesKey = tables.join(',');
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let again = false;

    // Serialize loads: if a change arrives mid-load, run exactly one more after.
    const run = async (why: string) => {
      if (running) { again = true; return; }
      running = true;
      const t0 = performance.now();
      try {
        await loadRef.current();
        debugLog(`live.${label}.loaded`, { why, ms: Math.round(performance.now() - t0) });
      } catch (e) {
        debugLog(`live.${label}.load_error`, { why, message: (e as Error).message });
      } finally {
        running = false;
        if (again) { again = false; void run('queued'); }
      }
    };
    const schedule = (why: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(why), DEBOUNCE_MS);
    };

    void run('mount');

    let ch = sb.channel(`live-${label}-${uuid()}`);
    for (const table of tablesKey.split(',')) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => {
        debugLog(`live.${label}.event`, { table, type: p.eventType });
        schedule(`realtime:${table}`);
      });
    }
    let isLive = false;
    ch.subscribe((s, err) => {
      debugLog(`live.${label}.channel`, { status: s, err: err?.message });
      isLive = s === 'SUBSCRIBED';
      setStatus(s === 'SUBSCRIBED' ? 'live' : s === 'CLOSED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'offline' : 'connecting');
    });

    // Fallback polling only while realtime is down (saves bandwidth when live).
    const poll = setInterval(() => { if (!isLive) void run('poll'); }, POLL_MS);
    const onVis = () => { if (document.visibilityState === 'visible') void run('visible'); };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
      void sb.removeChannel(ch);
    };
  }, [label, tablesKey]);

  return status;
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}
