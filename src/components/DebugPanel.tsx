import { useState, useSyncExternalStore } from 'react';
import { debugLog, getDebugEvents, subscribeDebug } from '../lib/debug';
import { storageIsPersistent } from '../lib/player';
import { configError, supabase, supabaseHost } from '../lib/supabase';

/** On-screen debug info for phones. Shown only with ?debug=1. */
export function DebugPanel({ playerId, nickname }: { playerId: string; nickname: string }) {
  const events = useSyncExternalStore(subscribeDebug, getDebugEvents);
  const [open, setOpen] = useState(true);

  const ping = async () => {
    if (!supabase) return debugLog('ping.skipped', configError);
    const t0 = performance.now();
    const [v, d] = await Promise.all([
      supabase.from('restaurant_visits').select('*', { count: 'exact', head: true }),
      supabase.from('dumpling_entries').select('*', { count: 'exact', head: true }),
    ]);
    debugLog('ping', {
      ms: Math.round(performance.now() - t0),
      visits: v.count, entries: d.count,
      errors: [v.error?.message, d.error?.message].filter(Boolean),
    });
  };

  return (
    <aside className="debug">
      <div className="card-head">
        <strong>debug</strong>
        <button type="button" className="link" onClick={() => setOpen(!open)}>{open ? 'hide' : 'show'}</button>
      </div>
      {open && (
        <>
          <table>
            <tbody>
              <tr><td>player_id</td><td><code>{playerId}</code></td></tr>
              <tr><td>nickname</td><td><code>{JSON.stringify(nickname)}</code></td></tr>
              <tr><td>storage</td><td>{storageIsPersistent ? 'localStorage ✓' : '⚠ memory only (resets on reload)'}</td></tr>
              <tr><td>supabase</td><td>{supabaseHost ?? '⚠ not configured'}</td></tr>
              <tr><td>secure ctx</td><td>{String(window.isSecureContext)}</td></tr>
            </tbody>
          </table>
          <button type="button" className="secondary" onClick={ping}>Ping DB (row counts)</button>
          <ol className="events">
            {events.map((e, i) => (
              <li key={i}>
                <code>{e.t}</code> <strong>{e.event}</strong>
                {e.data !== undefined && <pre>{JSON.stringify(e.data, null, 1)}</pre>}
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}
