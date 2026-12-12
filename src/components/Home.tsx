import { useEffect, useState } from 'react';
import { formatRemaining, formatWhen, type AppState } from '../lib/appState';

/** Live countdown to settings.flip_at; renders nothing if no timer is set or it has passed. */
export function Countdown({ app, big }: { app: AppState; big?: boolean }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const s = app.settings;
  if (!s?.flip_at) return null;
  const ms = Date.parse(s.flip_at) - app.serverNow();
  if (ms <= 0) return null;
  const opening = !app.live; // a pending flip from frozen opens the game; from live it closes it
  return (
    <div className={`countdown ${big ? 'big' : ''}`}>
      <div className="countdown-label">{opening ? 'Game opens in' : 'Game closes in'}</div>
      <div className="countdown-time">{formatRemaining(ms)}</div>
      <div className="help">{formatWhen(s.flip_at)}</div>
    </div>
  );
}

/** Shown in place of game actions while frozen. */
export function FrozenNotice({ app }: { app: AppState }) {
  if (!app.settings) return <p className="help">Loading…</p>;
  return (
    <section className="card frozen-card">
      <h2>❄️ The game isn't open right now</h2>
      <Countdown app={app} />
      {!app.settings.flip_at && <p className="help">The hosts will open it soon. This page updates by itself.</p>}
    </section>
  );
}

export function Home({ app }: { app: AppState }) {
  const s = app.settings;
  if (!s) return <p className="help">Loading…</p>;
  return (
    <>
      <section className={`card status-card ${app.live ? 'is-live' : 'is-frozen'}`}>
        <div className="status-line">{app.live ? '🟢 The game is LIVE' : '❄️ The game is not open yet'}</div>
        <Countdown app={app} big />
        {app.live && <p><a href="#log">Log dumplings →</a> · <a href="#bingo">Play bingo →</a></p>}
      </section>
      {s.home_blurb.trim() && <section className="card"><div className="blurb"><Linkify text={s.home_blurb} /></div></section>}
      <RulesCard rules={s.dumpling_rules} />
    </>
  );
}

export function RulesCard({ rules, collapsible }: { rules: string[]; collapsible?: boolean }) {
  const list = rules.filter((r) => r.trim());
  if (list.length === 0) return null;
  const body = <ol className="rules">{list.map((r, i) => <li key={i}>{r}</li>)}</ol>;
  return collapsible ? (
    <details className="card rules-card"><summary><strong>📜 Dumpling rules</strong></summary>{body}</details>
  ) : (
    <section className="card"><h2>📜 Dumpling rules</h2>{body}</section>
  );
}

/** Turns URLs in plain text into links (e.g. the Partiful link). Text is never parsed as HTML. */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : p))}</>;
}

/** Small countdown for the header; also keeps the browser tab title in sync. */
export function HeaderCountdown({ app }: { app: AppState }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const s = app.settings;
  const ms = s?.flip_at ? Date.parse(s.flip_at) - app.serverNow() : 0;
  const show = !!s?.flip_at && ms > 0;
  useEffect(() => {
    document.title = show ? `${app.live ? 'Ends' : 'Opens'} in ${formatRemaining(ms)} · Winni's Dumplingathon 🥟` : "Winni's Dumplingathon 🥟";
  });
  if (!show) return null;
  return <span className={`header-count ${app.live ? 'closing' : 'opening'}`}>{app.live ? '⏳ ends' : '⏳ opens'} {formatRemaining(ms)}</span>;
}
