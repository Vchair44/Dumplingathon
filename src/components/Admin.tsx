import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { debugLog } from '../lib/debug';
import { timeAgo, useLiveRefresh } from '../lib/live';
import { photoUrl, supabase } from '../lib/supabase';
import { VISIT_SELECT, type VisitRow } from '../lib/types';
import { LiveDot } from './Board';
import { clock, COMPLETION_COLS, loadChallenges, type Completion } from '../lib/bingo';
import { computeLive, formatWhen, type AppSettings, type AppState } from '../lib/appState';
import { Countdown } from './Home';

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
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session) { setIsAdmin(null); return; }
    void supabase.rpc('is_admin').then(({ data, error }) => {
      debugLog('admin.is_admin', { email: session.user.email, data, error: error?.message });
      setIsAdmin(data === true);
    });
  }, [session]);

  if (!supabase) return null;
  if (!session) return <Login />;
  if (isAdmin === null) return <p className="help">Checking admin access…</p>;
  if (!isAdmin) {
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
      {tab === 'home' && <HomeAdmin app={app} />}
      {tab === 'feed' && <AdminList />}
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
function HomeAdmin({ app }: { app: AppState }) {
  const s = app.settings;
  const [blurb, setBlurb] = useState<string | null>(null); // null = not edited
  const [mode, setMode] = useState<'countdown' | 'at'>('countdown');
  const [dur, setDur] = useState({ d: '0', h: '0', m: '30' });
  const [at, setAt] = useState('');
  const [action, setAction] = useState<'live' | 'freeze' | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!s) return <p className="help">Loading…</p>;
  const live = app.live;
  const timerAction = action ?? (live ? 'freeze' : 'live');

  const run = async (patch: Partial<AppSettings>, okText: string) => {
    setBusy(true);
    setMsg(null);
    const err = await saveSettings(patch);
    await app.reload().catch(() => {});
    setMsg(err ? { ok: false, text: err } : { ok: true, text: okText });
    setBusy(false);
    return !err;
  };

  const target = (): number | null => {
    if (mode === 'countdown') {
      const ms = ((+dur.d || 0) * 86400 + (+dur.h || 0) * 3600 + (+dur.m || 0) * 60) * 1000;
      return ms > 0 ? app.serverNow() + ms : null;
    }
    const t = at ? new Date(at).getTime() : NaN; // datetime-local is parsed as this device's local time
    return Number.isFinite(t) ? t : null;
  };
  const t = target();
  const tValid = t !== null && t > app.serverNow() + 5000;

  const setTimer = () => {
    if (!tValid || t === null) return;
    // State BEFORE the flip is the opposite of what the timer does (S2).
    void run({ frozen: timerAction === 'live', flip_at: new Date(t).toISOString() },
      `Timer set: game will ${timerAction === 'live' ? 'go live' : 'freeze'} at ${formatWhen(new Date(t).toISOString())}.`);
  };

  return (
    <>
      <section className={`card status-card ${live ? 'is-live' : 'is-frozen'}`}>
        <h2>Game status</h2>
        <div className="status-line">{live ? '🟢 LIVE: players can submit and play bingo' : '❄️ FROZEN: players can only browse'}</div>
        <Countdown app={app} />
        <div className="row-btns">
          <button type="button" className="primary" disabled={busy || live} onClick={() => void run({ frozen: false, flip_at: null }, 'The game is live.')}>
            Go live now
          </button>
          <button type="button" className="secondary" disabled={busy || !live} onClick={() => void run({ frozen: true, flip_at: null }, 'The game is frozen.')}>
            Freeze now
          </button>
        </div>
        {s.flip_at && computeLive(s, app.serverNow()) === live && Date.parse(s.flip_at) > app.serverNow() && (
          <button type="button" className="link" disabled={busy} onClick={() => void run({ frozen: !live, flip_at: null }, 'Timer cancelled.')}>
            Cancel timer
          </button>
        )}
      </section>

      <section className="card">
        <h2>⏱ Set a timer</h2>
        <div className="field">
          <span className="field-label">When the timer ends</span>
          <div className="seg">
            <button type="button" className={timerAction === 'live' ? 'on' : ''} onClick={() => setAction('live')}>Go live</button>
            <button type="button" className={timerAction === 'freeze' ? 'on' : ''} onClick={() => setAction('freeze')}>Freeze</button>
          </div>
          {timerAction === 'live' && live && <div className="help">⚠ The game is live now. Setting this freezes it until the timer ends.</div>}
          {timerAction === 'freeze' && !live && <div className="help">⚠ The game is frozen now. Setting this makes it live until the timer ends.</div>}
        </div>
        <div className="seg">
          <button type="button" className={mode === 'countdown' ? 'on' : ''} onClick={() => setMode('countdown')}>Countdown</button>
          <button type="button" className={mode === 'at' ? 'on' : ''} onClick={() => setMode('at')}>At date &amp; time</button>
        </div>
        {mode === 'countdown' ? (
          <div className="dur">
            {(['d', 'h', 'm'] as const).map((k) => (
              <label key={k}>
                <input type="number" inputMode="numeric" min={0} value={dur[k]} onChange={(e) => setDur({ ...dur, [k]: e.target.value })} />
                <span>{k === 'd' ? 'days' : k === 'h' ? 'hours' : 'minutes'}</span>
              </label>
            ))}
          </div>
        ) : (
          <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        )}
        <p className="help">{t !== null ? `Ends ${formatWhen(new Date(t).toISOString())}` : 'Pick a time.'}{t !== null && !tValid ? ' (must be in the future)' : ''}</p>
        <button type="button" className="primary wide" disabled={busy || !tValid} onClick={setTimer}>
          Set timer: {timerAction === 'live' ? 'go live' : 'freeze'}
        </button>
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
        <p className="help">Shown on everyone's Home tab, live. Line breaks are kept.</p>
      </section>

      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
    </>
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
      <p className="help">Shown on the Home tab and at the top of the Log tab.</p>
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
interface ChallengeRow { number: number; text: string; active: boolean }

function ChallengeEditor() {
  const [rows, setRows] = useState<ChallengeRow[] | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [newText, setNewText] = useState('');
  const [busy, setBusy] = useState<number | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('bingo_challenges').select('number, text, active').order('number');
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
        active challenges. Already-dealt boards keep their numbers, but text edits show up on them live.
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
  const [challenges, setChallenges] = useState<Map<number, string>>(new Map());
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
        const marks = b.bingo_completions.filter((c) => !c.retracted).sort((x, y) => y.completed_at.localeCompare(x.completed_at));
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
                  const p = photoUrl(c.photo_path);
                  const n = b.numbers[c.position];
                  return (
                    <li key={c.id} className={c.excluded ? 'is-excluded' : ''}>
                      {p ? <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="" loading="lazy" /></a> : <div className="no-photo">🎯</div>}
                      <div className="grow">
                        <div><strong>#{n}</strong> {challenges.get(n)}</div>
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

function AdminList() {
  const [visits, setVisits] = useState<VisitRow[] | null>(null);
  const [filter, setFilter] = useState('');
  const [onlyExcluded, setOnlyExcluded] = useState(false);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('restaurant_visits').select(VISIT_SELECT)
      .order('created_at', { ascending: false }).limit(500);
    if (error) { setError(error.message); throw new Error(error.message); }
    setVisits(data as unknown as VisitRow[]);
  }, []);
  const status = useLiveRefresh(load, 'admin');

  const toggle = async (table: 'restaurant_visits' | 'dumpling_entries', id: string, next: boolean) => {
    setPending((p) => new Set(p).add(id));
    setError(null);
    setError(await setExcluded(table, id, next)); // A0 check inside
    await load().catch(() => {});
    setPending((p) => { const n = new Set(p); n.delete(id); return n; });
  };

  const q = filter.trim().toLowerCase();
  const shown = (visits ?? []).filter((v) =>
    (!q || v.nickname.toLowerCase().includes(q) || v.restaurant_name.toLowerCase().includes(q)) &&
    (!onlyExcluded || v.excluded || v.dumpling_entries.some((e) => e.excluded)),
  );

  return (
    <>
      <section className="card">
        <div className="card-head"><h2>📰 Feed</h2><LiveDot status={status} /></div>
        <p className="help">Everything counts as soon as it's submitted. Tap Approved to deny an entry, or Denied to approve it again.</p>
        <input type="search" placeholder="Filter by player or restaurant" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="check"><input type="checkbox" checked={onlyExcluded} onChange={(e) => setOnlyExcluded(e.target.checked)} /> Only show denied</label>
      </section>
      {error && <div className="banner error-banner">{error}</div>}
      {visits === null ? <p className="help">Loading…</p> : shown.map((v) => {
        const vp = photoUrl(v.photo_path);
        return (
          <article key={v.id} className={`card admin-visit ${v.excluded ? 'is-excluded' : ''}`}>
            <div className="card-head">
              <div>
                <strong>{v.nickname}</strong> @ <strong>{v.restaurant_name}</strong>
                <div className="help">
                  {timeAgo(v.created_at)}{v.location_text ? ` · ${v.location_text}` : ''}
                  {v.lat !== null && <> · <a href={`https://maps.google.com/?q=${v.lat},${v.lng}`} target="_blank" rel="noreferrer">pin</a></>}
                </div>
              </div>
              <ToggleBtn excluded={v.excluded} busy={pending.has(v.id)} onClick={() => void toggle('restaurant_visits', v.id, !v.excluded)} />
            </div>
            {v.excluded && <div className="help">Whole visit denied: none of its dumplings count.</div>}
            {vp && <img className="feed-photo" src={vp} alt="" loading="lazy" />}
            {v.notes && <p className="help">{v.notes}</p>}
            <ul className="feed-entries">
              {v.dumpling_entries.map((e) => {
                const p = photoUrl(e.photo_path);
                const ratings = Object.entries(e.extras ?? {}).map(([k, val]) => `${k} ${String(val)}`).join(' · ');
                return (
                  <li key={e.id} className={e.excluded ? 'is-excluded' : ''}>
                    {p ? <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="" loading="lazy" /></a> : <div className="no-photo">🥟</div>}
                    <div className="grow">
                      <div><strong>{e.name}</strong> × {e.count} · final {e.final_rating}/5</div>
                      {ratings && <div className="help">{ratings}</div>}
                      {e.notes && <div className="help">{e.notes}</div>}
                    </div>
                    <ToggleBtn excluded={e.excluded} busy={pending.has(e.id)} onClick={() => void toggle('dumpling_entries', e.id, !e.excluded)} />
                  </li>
                );
              })}
            </ul>
          </article>
        );
      })}
    </>
  );
}

function ToggleBtn({ excluded, busy, onClick }: { excluded: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`toggle ${excluded ? 'off' : 'on'}`} disabled={busy} onClick={onClick}>
      {busy ? '…' : excluded ? '✗ Denied' : '✓ Approved'}
    </button>
  );
}
