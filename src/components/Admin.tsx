import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { debugLog } from '../lib/debug';
import { useLiveRefresh } from '../lib/live';
import { ADMIN_DEVICE_KEY, supabase } from '../lib/supabase';
import { Photo } from './Photo';
import { Feed, LiveDot } from './Feed';
import { clock, COMPLETION_COLS, loadChallenges, type Challenge, type Completion } from '../lib/bingo';
import { formatWhen, type AppSettings, type AppState } from '../lib/appState';
import { Countdown } from './Home';
import { Md, MD_HINT } from './Md';

// Shared host login: /admin asks only for the password and signs in as this
// Supabase user. The password lives only in Supabase Auth, never in this code.
const ADMIN_EMAIL = 'admin@dumplingathon.com';

/**
 * Admin page (/admin). Moderation only flips `excluded` (I3); settings and the
 * challenge list are editable by admins only (S4).
 * A0. After each toggle we check the UPDATE actually touched exactly 1 row.
 *     RLS silently filters non-admin updates to 0 rows, so without this check
 *     a non-admin would see "success" with nothing changed.
 */
export function Admin({ app }: { app: AppState }) {
  const [session, setSession] = useState<Session | null>(null);
  const [dev, setDev] = useState<DeviceStatus | null>(null);
  const [check, setCheck] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // D2: register/look up this device after sign-in.
  useEffect(() => {
    if (!supabase || !session) { setDev(null); return; }
    if (!ADMIN_DEVICE_KEY) { setDev({ admin: true, approved: false, code: '—', noStorage: true }); return; }
    void supabase.rpc('admin_register_device', { p_device_key: ADMIN_DEVICE_KEY, p_label: deviceLabel() }).then(({ data, error }) => {
      debugLog('admin.device', { email: session.user.email, data, error: error?.message });
      setDev(error ? { admin: false, approved: false, code: '—' } : (data as DeviceStatus));
    });
  }, [session, check]);

  if (!supabase) return null;
  if (!session) return <Login />;
  if (dev === null) return <p className="help">Checking admin access…</p>;
  if (dev.admin && !dev.approved) {
    return (
      <section className="card">
        <h2>🔒 This device isn't approved</h2>
        {dev.noStorage ? (
          <p>This browser blocks storage (private mode?), so it can't be approved. Use a normal browser window.</p>
        ) : dev.revoked ? (
          <p>This device was removed from the admin list.</p>
        ) : (
          <>
            <p>Device code: <strong className="device-code">{dev.code}</strong></p>
            <p className="help">On an approved device, open Admin → Home → 🔐 Devices and approve the device with this code. Then tap Check again.</p>
          </>
        )}
        <div className="row-btns">
          <button type="button" className="primary" onClick={() => setCheck((c) => c + 1)}>Check again</button>
          <button type="button" className="link" onClick={() => void supabase!.auth.signOut()}>sign out</button>
        </div>
      </section>
    );
  }
  if (!dev.admin) {
    return (
      <section className="card">
        <h2>Not an admin</h2>
        <p>Signed in as <code>{session.user.email}</code>, but this account isn't in <code>public.admins</code>.</p>
        <p className="help">Run the admin INSERT from ADMIN.md in the Supabase SQL Editor, then reload.</p>
        <button type="button" className="secondary" onClick={() => void supabase!.auth.signOut()}>Sign out</button>
      </section>
    );
  }
  return <AdminTabs email={session.user.email ?? ''} app={app} />;
}

interface DeviceStatus { admin: boolean; approved: boolean; revoked?: boolean; code: string; noStorage?: boolean }

/** Friendly default label like "iPhone · Safari" (editable in the Devices list). */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

// ---------------------------------------------------------------------
// Devices: approve / revoke / rename, lock enrollment (D1–D3)
// ---------------------------------------------------------------------
interface AdminDevice { id: string; key_hash: string; label: string; approved: boolean; revoked: boolean; created_at: string; last_seen: string | null }

function DevicesAdmin({ app }: { app: AppState }) {
  const [devices, setDevices] = useState<AdminDevice[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('admin_devices').select('*').order('created_at');
    if (error) throw new Error(error.message);
    setDevices(data as AdminDevice[]);
  }, []);
  useLiveRefresh(load, 'devices', ['admin_devices']);

  const open = app.settings?.admin_enrollment_open ?? true;
  const myHash = useDeviceHash();

  const patch = async (id: string, p: Partial<AdminDevice>) => {
    setMsg(null);
    const { data, error } = await supabase!.from('admin_devices').update(p).eq('id', id).select('id');
    debugLog('admin.device.update', { id, p, rows: data?.length, error: error?.message });
    if (error || data?.length !== 1) setMsg({ ok: false, text: error?.message ?? 'Nothing changed. Is this device still approved?' });
    await load().catch(() => {});
  };
  const setOpen = async (next: boolean) => {
    setConfirmLock(false);
    const err = await saveSettings({ admin_enrollment_open: next });
    await app.reload().catch(() => {});
    setMsg(err ? { ok: false, text: err } : { ok: true, text: next ? 'Enrollment reopened: new admin devices are approved on sign-in.' : 'Locked: only approved devices can use /admin.' });
  };

  const active = (devices ?? []).filter((d) => d.approved && !d.revoked);
  return (
    <section className="card">
      <h2>🔐 Devices ({active.length} approved)</h2>
      <div className={`banner ${open ? 'ok-banner' : 'lock-banner'}`}>
        {open ? '🔓 Enrollment OPEN: any device that signs in with the password is approved automatically.'
          : '🔒 LOCKED: only the devices below can use /admin. New devices show up as pending.'}
      </div>
      <ul className="plain device-list">
        {(devices ?? []).map((d) => (
          <li key={d.id} className={d.revoked ? 'is-excluded' : ''}>
            <div className="grow">
              <strong>{d.label}</strong>{d.key_hash === myHash && <span className="help"> (this device)</span>}
              <div className="help">code {d.key_hash.slice(0, 8).toUpperCase()} · {d.revoked ? 'removed' : d.approved ? '✓ approved' : '⏳ pending'}</div>
            </div>
            <span className="row-btns">
              {!d.approved && !d.revoked && <button type="button" className="primary small" onClick={() => void patch(d.id, { approved: true })}>Approve</button>}
              {!d.revoked && d.key_hash !== myHash && <button type="button" className="link danger" onClick={() => void patch(d.id, { revoked: true })}>remove</button>}
              {d.revoked && <button type="button" className="link" onClick={() => void patch(d.id, { revoked: false, approved: true })}>restore</button>}
              <button type="button" className="link" onClick={() => {
                const l = window.prompt('Name this device:', d.label);
                if (l && l.trim()) void patch(d.id, { label: l.trim().slice(0, 60) });
              }}>rename</button>
            </span>
          </li>
        ))}
      </ul>
      {open ? (
        <button type="button" className={`primary wide ${confirmLock ? 'danger-bg' : ''}`}
          onClick={() => (confirmLock ? void setOpen(false) : setConfirmLock(true))}>
          {confirmLock ? `Tap again: lock to these ${active.length} devices` : '🔒 Lock enrollment'}
        </button>
      ) : (
        <button type="button" className="link" onClick={() => void setOpen(true)}>reopen enrollment</button>
      )}
      <p className="help">Each browser counts as its own device (Chrome and Safari on one laptop = 2). Clearing site data or a private window makes a new device. Locked out? See UPDATE_12-12.md for the one-line recovery.</p>
      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
    </section>
  );
}

function useDeviceHash(): string | null {
  const [h, setH] = useState<string | null>(null);
  useEffect(() => {
    if (!ADMIN_DEVICE_KEY || !crypto.subtle) return;
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(ADMIN_DEVICE_KEY))
      .then((buf) => setH([...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')));
  }, []);
  return h;
}

type AdminTab = 'home' | 'feed' | 'bingo' | 'submission';

function AdminTabs({ email, app }: { email: string; app: AppState }) {
  const [tab, setTab] = useState<AdminTab>('home');
  const tabs: [AdminTab, string][] = [['home', '🏠 Home'], ['feed', '📰 Feed'], ['bingo', '🎯 Bingo'], ['submission', '🥟 Submission']];
  return (
    <>
      <p className="help">
        Signed in as {email} · {app.live ? '🟢 live' : '❄️ frozen'} ·{' '}
        <button type="button" className="link" onClick={() => void supabase!.auth.signOut()}>sign out</button>
      </p>
      <div className="seg seg-4">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'home' && <><HomeAdmin app={app} /><PlayersAdmin /><DevicesAdmin app={app} /></>}
      {tab === 'feed' && <Feed playerId={null} admin />}
      {tab === 'bingo' && <><ChallengeEditor /><BingoAdmin /></>}
      {tab === 'submission' && <RulesAdmin app={app} />}
    </>
  );
}

/** Update the single settings row; A0: treat "0 rows changed" as an error. */
async function saveSettings(patch: Partial<AppSettings>): Promise<string | null> {
  const { data, error } = await supabase!.from('app_settings').update(patch).eq('id', 1).select('id');
  debugLog('admin.settings', { patch, rows: data?.length, error: error?.message });
  if (error) return error.message;
  if (data?.length !== 1) return 'Nothing was saved. Are you still signed in as an admin?';
  return null;
}

// ---------------------------------------------------------------------
// Home: blurb + freeze switch with timer
// ---------------------------------------------------------------------
/** ISO → value for <input type="datetime-local"> in this device's time zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (v: string): number | null => {
  const t = v ? new Date(v).getTime() : NaN; // datetime-local is parsed as this device's local time
  return Number.isFinite(t) ? t : null;
};

/** One line describing the saved schedule (S2'). */
function scheduleSummary(s: AppSettings, now: number): string {
  if (s.frozen) return 'Frozen until you change it.';
  const open = s.open_at ? Date.parse(s.open_at) : null;
  const close = s.close_at ? Date.parse(s.close_at) : null;
  if (close !== null && now >= close) return `Window ended ${formatWhen(s.close_at!)}. Frozen until you change it.`;
  if (open !== null && now < open) return `Opens ${formatWhen(s.open_at!)}, ${close !== null ? `closes ${formatWhen(s.close_at!)}` : 'stays open until you freeze it'}.`;
  if (close !== null) return `Live until ${formatWhen(s.close_at!)}, then frozen.`;
  return 'Live until you freeze it.';
}

function HomeAdmin({ app }: { app: AppState }) {
  const s = app.settings;
  const [blurb, setBlurb] = useState<string | null>(null); // null = not edited
  const [mode, setMode] = useState<'for' | 'window'>('for');
  const [dur, setDur] = useState({ d: '0', h: '2', m: '0' });
  const [start, setStart] = useState<string | null>(null); // null = prefill from saved settings
  const [end, setEnd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!s) return <p className="help">Loading…</p>;
  const live = app.live;
  const now = app.serverNow();

  const run = async (patch: Partial<AppSettings>, okText: string) => {
    setBusy(true);
    setMsg(null);
    debugLog('admin.schedule', patch);
    const err = await saveSettings(patch);
    await app.reload().catch(() => {});
    setMsg(err ? { ok: false, text: err } : { ok: true, text: okText });
    setBusy(false);
    return !err;
  };

  // "Live now for X"
  const durMs = ((+dur.d || 0) * 86400 + (+dur.h || 0) * 3600 + (+dur.m || 0) * 60) * 1000;
  const forEnd = durMs > 0 ? now + durMs : null;

  // "Scheduled window": start required, end optional (blank = until frozen by hand)
  const startV = start ?? toLocalInput(s.open_at);
  const endV = end ?? toLocalInput(s.close_at);
  const startT = fromLocalInput(startV);
  const endT = fromLocalInput(endV);
  const winError =
    startT === null ? 'Pick a start time.'
    : endV && endT === null ? 'That end time isn\'t valid.'
    : endT !== null && endT <= startT ? 'The end must be after the start.'
    : endT !== null && endT <= now + 5000 ? 'The end must be in the future.'
    : null;

  return (
    <>
      <section className={`card status-card ${live ? 'is-live' : 'is-frozen'}`}>
        <h2>Game status</h2>
        <div className="status-line">{live ? '🟢 LIVE: players can submit and play bingo' : '❄️ FROZEN: players can only browse'}</div>
        <p className="help schedule-summary">{scheduleSummary(s, now)}</p>
        <Countdown app={app} />
        <div className="row-btns">
          <button type="button" className="primary" disabled={busy || (live && !s.open_at && !s.close_at)}
            onClick={() => void run({ frozen: false, open_at: null, close_at: null }, 'The game is live until you freeze it.')}>
            Live now
          </button>
          <button type="button" className="secondary" disabled={busy || (s.frozen && !s.open_at && !s.close_at)}
            onClick={() => void run({ frozen: true, open_at: null, close_at: null }, 'The game is frozen until you change it.')}>
            Freeze now
          </button>
        </div>
        <p className="help">Both clear any schedule.</p>
      </section>

      <section className="card">
        <h2>⏱ Schedule</h2>
        <div className="seg">
          <button type="button" className={mode === 'for' ? 'on' : ''} onClick={() => setMode('for')}>Live now for…</button>
          <button type="button" className={mode === 'window' ? 'on' : ''} onClick={() => setMode('window')}>Start &amp; end time</button>
        </div>
        {mode === 'for' ? (
          <>
            <div className="dur">
              {(['d', 'h', 'm'] as const).map((k) => (
                <label key={k}>
                  <input type="number" inputMode="numeric" min={0} value={dur[k]} onChange={(e) => setDur({ ...dur, [k]: e.target.value })} />
                  <span>{k === 'd' ? 'days' : k === 'h' ? 'hours' : 'minutes'}</span>
                </label>
              ))}
            </div>
            <p className="help">{forEnd ? `Live from now until ${formatWhen(new Date(forEnd).toISOString())}, then frozen.` : 'Enter a length.'}</p>
            <button type="button" className="primary wide" disabled={busy || !forEnd}
              onClick={() => forEnd && void run({ frozen: false, open_at: null, close_at: new Date(forEnd).toISOString() },
                `Live until ${formatWhen(new Date(forEnd).toISOString())}.`)}>
              Go live for this long
            </button>
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Start</span>
              <input type="datetime-local" value={startV} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">End <span className="opt">(optional: blank = stays open until you freeze it)</span></span>
              <input type="datetime-local" value={endV} onChange={(e) => setEnd(e.target.value)} />
            </label>
            <p className="help">
              {winError ?? `Frozen until ${formatWhen(new Date(startT!).toISOString())}, then live${endT !== null ? ` until ${formatWhen(new Date(endT).toISOString())}, then frozen` : ''}. A start in the past means live right away.`}
            </p>
            <button type="button" className="primary wide" disabled={busy || winError !== null}
              onClick={() => startT !== null && void run(
                { frozen: false, open_at: new Date(startT).toISOString(), close_at: endT !== null ? new Date(endT).toISOString() : null },
                'Schedule saved.').then((ok) => { if (ok) { setStart(null); setEnd(null); } })}>
              Save schedule
            </button>
          </>
        )}
        <p className="help">Times are this device's time zone. The server's clock decides when it actually flips.</p>
      </section>

      <section className="card">
        <h2>📝 Home page text</h2>
        <textarea rows={8} maxLength={5000} value={blurb ?? s.home_blurb} onChange={(e) => setBlurb(e.target.value)} />
        <div className="row-btns">
          <button type="button" className="primary" disabled={busy || blurb === null || blurb === s.home_blurb}
            onClick={() => void run({ home_blurb: blurb ?? '' }, 'Home text saved.').then((ok) => ok && setBlurb(null))}>
            Save text
          </button>
          {blurb !== null && <button type="button" className="link" onClick={() => setBlurb(null)}>discard changes</button>}
        </div>
        <p className="help">Shown on everyone's Home tab, live. {MD_HINT}</p>
        {blurb !== null && blurb.trim() && <><div className="field-label">Preview</div><div className="md-preview"><Md text={blurb} className="blurb" /></div></>}
      </section>

      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
    </>
  );
}

// ---------------------------------------------------------------------
// Players: rename / reset PIN (A5)
// ---------------------------------------------------------------------
function PlayersAdmin() {
  const [players, setPlayers] = useState<{ id: string; nickname: string }[] | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('players').select('id, nickname').order('nickname');
    if (error) throw new Error(error.message);
    setPlayers(data as { id: string; nickname: string }[]);
  }, []);
  useLiveRefresh(load, 'players', ['players']);

  const act = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setMsg(null);
    const { error } = await supabase!.rpc(fn, args);
    debugLog(`admin.${fn}`, { args, error: error?.message });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: ok });
    await load().catch(() => {});
  };

  const shown = (players ?? []).filter((p) => p.nickname.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="card">
      <div className="card-head">
        <h2>👥 Players ({players?.length ?? '…'})</h2>
        <button type="button" className="link" onClick={() => setOpen(!open)}>{open ? 'hide' : 'manage'}</button>
      </div>
      <p className="help">Reset a forgotten PIN or fix a nickname. Resetting a PIN signs that player out everywhere.</p>
      {open && (
        <>
          <input type="search" placeholder="Find a player" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="plain player-list">
            {shown.map((p) => (
              <li key={p.id}>
                <strong>{p.nickname}</strong>
                <span className="row-btns">
                  <button type="button" className="link" onClick={() => {
                    const pin = window.prompt(`New 4-digit PIN for ${p.nickname}:`);
                    if (pin !== null) void act('admin_set_pin', { p_player_id: p.id, p_pin: pin.trim() }, `PIN for ${p.nickname} reset.`);
                  }}>reset PIN</button>
                  <button type="button" className="link" onClick={() => {
                    const name = window.prompt(`New nickname for ${p.nickname}:`, p.nickname);
                    if (name !== null && name.trim() && name.trim() !== p.nickname) void act('admin_rename_player', { p_player_id: p.id, p_nickname: name }, 'Renamed.');
                  }}>rename</button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------
// Submission: editable rule list
// ---------------------------------------------------------------------
function RulesAdmin({ app }: { app: AppState }) {
  const saved = app.settings?.dumpling_rules ?? [];
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!app.settings) return <p className="help">Loading…</p>;

  const rules = draft ?? saved;
  const edit = (next: string[]) => setDraft(next);
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rules.length) return;
    const n = [...rules];
    [n[i], n[j]] = [n[j], n[i]];
    edit(n);
  };
  const clean = rules.map((r) => r.trim()).filter(Boolean);
  const dirty = draft !== null && JSON.stringify(clean) !== JSON.stringify(saved);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const err = await saveSettings({ dumpling_rules: clean });
    await app.reload().catch(() => {});
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Rules saved.' });
    if (!err) setDraft(null);
    setBusy(false);
  };

  return (
    <section className="card">
      <h2>📜 Dumpling submission rules</h2>
      <p className="help">Shown on the Home tab and at the top of the Post tab. Inline markdown works: **bold**, *italics*, [link text](https://…).</p>
      <ol className="rule-edit">
        {rules.map((r, i) => (
          <li key={i}>
            <textarea rows={2} maxLength={300} value={r} onChange={(e) => edit(rules.map((x, k) => (k === i ? e.target.value : x)))} />
            <div className="rule-btns">
              <button type="button" className="link" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className="link" disabled={i === rules.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className="link danger" onClick={() => edit(rules.filter((_, k) => k !== i))} aria-label="Delete">✕</button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="secondary wide" onClick={() => edit([...rules, ''])}>+ Add rule</button>
      <div className="row-btns">
        <button type="button" className="primary" disabled={busy || !dirty} onClick={() => void save()}>Save rules</button>
        {draft !== null && <button type="button" className="link" onClick={() => setDraft(null)}>discard changes</button>}
      </div>
      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------
// Bingo: editable challenge list
// ---------------------------------------------------------------------
interface ChallengeRow { number: number; text: string; active: boolean; requires_dumpling: boolean }

function ChallengeEditor() {
  const [rows, setRows] = useState<ChallengeRow[] | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [newText, setNewText] = useState('');
  const [busy, setBusy] = useState<number | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('bingo_challenges').select('number, text, active, requires_dumpling').order('number');
    if (error) throw new Error(error.message);
    setRows(data as ChallengeRow[]);
  }, []);
  useLiveRefresh(load, 'challenges', ['bingo_challenges']);

  const update = async (n: number, patch: Partial<ChallengeRow>) => {
    setBusy(n);
    setError(null);
    const { data, error } = await supabase!.from('bingo_challenges').update(patch).eq('number', n).select('number');
    debugLog('admin.challenge.update', { n, patch, rows: data?.length, error: error?.message });
    if (error) setError(error.message);
    else if (data?.length !== 1) setError('Nothing was saved. Are you still signed in as an admin?');
    else if (patch.text !== undefined) setEdits((e) => { const next = { ...e }; delete next[n]; return next; });
    await load().catch(() => {});
    setBusy(null);
  };

  const add = async () => {
    const text = newText.trim();
    if (!text || !rows) return;
    setBusy('new');
    setError(null);
    const number = Math.max(0, ...rows.map((r) => r.number)) + 1;
    const { error } = await supabase!.from('bingo_challenges').insert({ number, text });
    debugLog('admin.challenge.add', { number, error: error?.message });
    if (error) setError(error.message);
    else setNewText('');
    await load().catch(() => {});
    setBusy(null);
  };

  const active = rows?.filter((r) => r.active).length ?? 0;

  return (
    <section className="card">
      <div className="card-head">
        <h2>📋 Challenge list</h2>
        <button type="button" className="link" onClick={() => setOpen(!open)}>{open ? 'hide' : `edit (${rows?.length ?? '…'})`}</button>
      </div>
      <p className="help">
        {active} active {active < 16 && <strong className="error">(boards need at least 16!)</strong>}. New boards draw from
        active challenges. Locked boards keep their numbers, but text edits show up on them live. Tick 🥟 for challenges that must be completed by posting a dumpling. Inline markdown works: **bold**, *italics*, [link text](https://…).
      </p>
      {open && rows && (
        <>
          <ol className="challenge-edit">
            {rows.map((r) => {
              const val = edits[r.number] ?? r.text;
              const dirty = edits[r.number] !== undefined && edits[r.number].trim() !== r.text;
              return (
                <li key={r.number} className={r.active ? '' : 'is-excluded'}>
                  <span className="sq-num">#{r.number}</span>
                  <textarea rows={2} maxLength={300} value={val} onChange={(e) => setEdits({ ...edits, [r.number]: e.target.value })} />
                  <div className="rule-btns">
                    {dirty && <button type="button" className="primary small" disabled={busy === r.number || !val.trim()}
                      onClick={() => void update(r.number, { text: val.trim() })}>Save</button>}
                    <label className="check small"><input type="checkbox" checked={r.active} disabled={busy === r.number}
                      onChange={(e) => void update(r.number, { active: e.target.checked })} /> active</label>
                    <label className="check small" title="Completed by posting a dumpling for it"><input type="checkbox" checked={r.requires_dumpling} disabled={busy === r.number}
                      onChange={(e) => void update(r.number, { requires_dumpling: e.target.checked })} /> 🥟 needs dumpling</label>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="field">
            <label className="field-label" htmlFor="newch">Add a challenge</label>
            <textarea id="newch" rows={2} maxLength={300} value={newText} onChange={(e) => setNewText(e.target.value)} />
            <button type="button" className="secondary" disabled={busy === 'new' || !newText.trim()} onClick={() => void add()}>+ Add</button>
          </div>
        </>
      )}
      {error && <div className="banner error-banner">{error}</div>}
    </section>
  );
}

/** Shared toggle with the A0 "exactly one row changed" check. */
async function setExcluded(table: string, id: string, next: boolean): Promise<string | null> {
  const { data, error } = await supabase!.from(table).update({ excluded: next }).eq('id', id).select('id, excluded');
  debugLog('admin.toggle', { table, id, next, rows: data?.length, error: error?.message });
  if (error) return error.message;
  if (data?.length !== 1) return `Update affected ${data?.length ?? 0} rows (expected 1). Are you still an admin?`;
  return null;
}

interface AdminBoard {
  id: string;
  numbers: number[];
  excluded: boolean;
  created_at: string;
  players: { nickname: string } | null;
  bingo_completions: Completion[];
}

function BingoAdmin() {
  const [boards, setBoards] = useState<AdminBoard[] | null>(null);
  const [challenges, setChallenges] = useState<Map<number, Challenge>>(new Map());
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [b, ch] = await Promise.all([
      supabase!.from('bingo_boards')
        .select(`id, numbers, excluded, created_at, players(nickname), bingo_completions(${COMPLETION_COLS})`)
        .order('created_at', { ascending: true }),
      loadChallenges(),
    ]);
    if (b.error) { setError(b.error.message); throw new Error(b.error.message); }
    setBoards(b.data as unknown as AdminBoard[]);
    setChallenges(ch);
  }, []);
  const status = useLiveRefresh(load, 'bingoadmin', ['bingo_boards', 'bingo_completions', 'bingo_challenges']);

  const toggle = async (table: string, id: string, next: boolean) => {
    setPending((p) => new Set(p).add(id));
    setError(await setExcluded(table, id, next));
    await load().catch(() => {});
    setPending((p) => { const n = new Set(p); n.delete(id); return n; });
  };

  const q = filter.trim().toLowerCase();
  const shown = (boards ?? []).filter((b) => !q || (b.players?.nickname ?? '').toLowerCase().includes(q));

  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Bingo boards</h2><LiveDot status={status} /></div>
        <input type="search" placeholder="Filter by player" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </section>
      {error && <div className="banner error-banner">{error}</div>}
      {boards === null ? <p className="help">Loading…</p> : shown.map((b) => {
        const marks = (b.bingo_completions ?? []).filter((c) => !c.retracted).sort((x, y) => y.completed_at.localeCompare(x.completed_at));
        return (
          <article key={b.id} className={`card admin-visit ${b.excluded ? 'is-excluded' : ''}`}>
            <div className="card-head">
              <div><strong>{b.players?.nickname ?? '?'}</strong> <span className="help">· {marks.filter((c) => !c.excluded).length}/16 counted</span></div>
              <ToggleBtn excluded={b.excluded} busy={pending.has(b.id)} onClick={() => void toggle('bingo_boards', b.id, !b.excluded)} />
            </div>
            {b.excluded && <div className="help">Whole board denied: nothing on it counts.</div>}
            {marks.length === 0 ? <p className="help">No squares marked yet.</p> : (
              <ul className="feed-entries">
                {marks.map((c) => {
                  const n = b.numbers[c.position];
                  return (
                    <li key={c.id} className={c.excluded ? 'is-excluded' : ''}>
                      {c.photo_path ? <Photo path={c.photo_path} /> : <div className="no-photo">🎯</div>}
                      <div className="grow">
                        <div><strong>#{n}</strong> <Md text={challenges.get(n)?.text ?? ''} inline /></div>
                        <div className="help">{clock(c.completed_at)}{c.note ? ` · ${c.note}` : ''}</div>
                      </div>
                      <ToggleBtn excluded={c.excluded} busy={pending.has(c.id)} onClick={() => void toggle('bingo_completions', c.id, !c.excluded)} />
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        );
      })}
    </>
  );
}

function Login() {
  const [email, setEmail] = useState(ADMIN_EMAIL);
  const [otherAccount, setOtherAccount] = useState(false);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
    debugLog('admin.login', { email: email.trim(), error: error?.message });
    if (error) setErr(error.message === 'Invalid login credentials' ? 'Wrong password.' : error.message);
    setBusy(false);
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Host sign in</h2>
      {otherAccount ? (
        <div className="field"><label className="field-label" htmlFor="ae">Email</label>
          <input id="ae" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      ) : (
        <input type="hidden" autoComplete="username" value={email} readOnly />
      )}
      <div className="field"><label className="field-label" htmlFor="ap">Password</label>
        <input id="ap" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {err && <div className="banner error-banner">{err}</div>}
      <button type="submit" className="primary wide" disabled={busy || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
      {!otherAccount && <button type="button" className="link" onClick={() => { setOtherAccount(true); setEmail(''); }}>use a different account</button>}
    </form>
  );
}

function ToggleBtn({ excluded, busy, onClick }: { excluded: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`toggle ${excluded ? 'off' : 'on'}`} disabled={busy} onClick={onClick}>
      {busy ? '…' : excluded ? '✗ Denied' : '✓ Approved'}
    </button>
  );
}
