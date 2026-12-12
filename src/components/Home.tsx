import { useEffect, useState } from 'react';
import { formatRemaining, formatWhen, gameOver, nextChange, type AppState } from '../lib/appState';
import { SITE_LABEL } from '../lib/supabase';
import { Framed } from './Framed';
import { Md } from './Md';

/** Live countdown to the next open/close (S2'); renders nothing if nothing is scheduled. */
export function Countdown({ app, big }: { app: AppState; big?: boolean }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const s = app.settings;
  const next = s ? nextChange(s, app.serverNow()) : null;
  if (!next) return null;
  const ms = Date.parse(next.at) - app.serverNow();
  if (ms <= 0) return null;
  return (
    <div className={`countdown ${big ? 'big' : ''}`}>
      <div className="countdown-label">{next.kind === 'open' ? 'Game opens in' : 'Game closes in'}</div>
      <div className="countdown-time">{formatRemaining(ms)}</div>
      <div className="help">{formatWhen(next.at)}</div>
    </div>
  );
}

/** Shown in place of game actions while frozen. */
export function FrozenNotice({ app }: { app: AppState }) {
  if (!app.settings) return <p className="help">Loading…</p>;
  return (
    <Framed className="card frozen-card">
      <h2>{gameOver(app) ? "🏁 The Dumplingathon is over" : "❄️ The game isn't open right now"}</h2>
      <Countdown app={app} />
      {!nextChange(app.settings, app.serverNow()) && !gameOver(app) && <p className="help">The hosts will open it soon. This page updates by itself.</p>}
    </Framed>
  );
}

export function Home({ app }: { app: AppState }) {
  const s = app.settings;
  if (!s) return <p className="help">Loading…</p>;
  return (
    <>
      <Framed className="card hero">
        <img className="hero-seal" src="/ida-seal.webp" width={230} height={230}
          alt="Seal of the Intraplanetary Dumpling Alliance: a soup dumpling inside a fret ring, motto 'Omnia amore involuta · Fiant offae · Amor omnibus involutus'" />
        <p className="hero-caption">Intraplanetary Dumpling Alliance</p>
        <p className="hero-sub">Winni's Dumplingathon</p>
      </Framed>
      <section className={`card status-card ${app.live ? 'is-live' : 'is-frozen'}`}>
        <div className="status-line">{app.live ? '🟢 The game is LIVE' : gameOver(app) ? '🏁 The Dumplingathon is over' : '❄️ The game is not open yet'}</div>
        <Countdown app={app} big />
        {app.live && <p><a href="#log">Log dumplings →</a> · <a href="#bingo">Play bingo →</a></p>}
      </section>
      {s.home_blurb.trim() && <section className="card"><Md text={s.home_blurb} className="blurb" /></section>}
      <RulesCard rules={s.dumpling_rules} />
    </>
  );
}

export function RulesCard({ rules, collapsible }: { rules: string[]; collapsible?: boolean }) {
  const list = rules.filter((r) => r.trim());
  if (list.length === 0) return null;
  const body = <ol className="rules">{list.map((r, i) => <li key={i}><Md text={r} inline /></li>)}</ol>;
  return collapsible ? (
    <details className="card rules-card"><summary><strong>📜 Dumpling rules</strong></summary>{body}</details>
  ) : (
    <section className="card"><h2>📜 Dumpling rules</h2>{body}</section>
  );
}


/** Small countdown for the header; also keeps the browser tab title in sync. */
export function HeaderCountdown({ app }: { app: AppState }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const s = app.settings;
  const next = s ? nextChange(s, app.serverNow()) : null;
  const ms = next ? Date.parse(next.at) - app.serverNow() : 0;
  const show = !!next && ms > 0;
  const closing = next?.kind === 'close';
  useEffect(() => {
    const base = show ? `${closing ? 'Ends' : 'Opens'} in ${formatRemaining(ms)} · Winni's Dumplingathon 🥟` : "Winni's Dumplingathon 🥟";
    document.title = SITE_LABEL ? `[${SITE_LABEL}] ${base}` : base;
  });
  if (!show) return null;
  return <span className={`header-count ${closing ? 'closing' : 'opening'}`}>{closing ? '⏳ ends' : '⏳ opens'} {formatRemaining(ms)}</span>;
}
