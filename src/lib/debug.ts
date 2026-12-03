// Debug instrumentation. Enabled with ?debug=1 in the URL (sticky for the tab).
// Every network call and state transition worth knowing about goes through
// debugLog(), which always prints to the console and, when enabled, feeds the
// on-screen DebugPanel (useful on phones, where you can't open devtools).

export interface DebugEvent {
  t: string; // HH:MM:SS.mmm
  event: string;
  data?: unknown;
}

const MAX_EVENTS = 50;
let events: DebugEvent[] = [];
const listeners = new Set<() => void>();

export const debugEnabled = (() => {
  try {
    if (new URLSearchParams(window.location.search).has('debug')) sessionStorage.setItem('debug', '1');
    return sessionStorage.getItem('debug') === '1';
  } catch {
    return new URLSearchParams(window.location.search).has('debug');
  }
})();

export function debugLog(event: string, data?: unknown): void {
  const t = new Date().toISOString().slice(11, 23);
  console.debug(`[dbg ${t}] ${event}`, data ?? '');
  events = [{ t, event, data }, ...events].slice(0, MAX_EVENTS);
  listeners.forEach((l) => l());
}

export function subscribeDebug(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getDebugEvents(): DebugEvent[] {
  return events;
}
