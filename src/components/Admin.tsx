import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { debugLog } from '../lib/debug';
import { timeAgo, useLiveRefresh } from '../lib/live';
import { photoUrl, supabase } from '../lib/supabase';
import { VISIT_SELECT, type VisitRow } from '../lib/types';
import { LiveDot } from './Board';
import { clock, COMPLETION_COLS, loadChallenges, type Completion } from '../lib/bingo';

/**
 * Admin page (#admin). Only flips `excluded`; the DB permits nothing else (I3).
 * A0. After each toggle we check the UPDATE actually touched exactly 1 row.
 *     RLS silently filters non-admin updates to 0 rows, so without this check
 *     a non-admin would see "success" with nothing changed.
 */
export function Admin() {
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
        <p className="help">Run the admin INSERT from the README in the Supabase SQL Editor, then reload.</p>
        <button type="button" className="secondary" onClick={() => void supabase!.auth.signOut()}>Sign out</button>
      </section>
    );
  }
  return <AdminTabs email={session.user.email ?? ''} />;
}

function AdminTabs({ email }: { email: string }) {
  const [tab, setTab] = useState<'dumplings' | 'bingo'>('dumplings');
  return (
    <>
      <div className="seg">
        <button type="button" className={tab === 'dumplings' ? 'on' : ''} onClick={() => setTab('dumplings')}>🥟 Dumplings</button>
        <button type="button" className={tab === 'bingo' ? 'on' : ''} onClick={() => setTab('bingo')}>🎯 Bingo</button>
      </div>
      {tab === 'dumplings' ? <AdminList email={email} /> : <BingoAdmin />}
    </>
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
        <p className="help">Challenge text is edited in Supabase → Table Editor → bingo_challenges. Changes show up live.</p>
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
            {b.excluded && <div className="help">Whole board excluded: nothing on it counts.</div>}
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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
    debugLog('admin.login', { email: email.trim(), error: error?.message });
    if (error) setErr(error.message);
    setBusy(false);
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Admin sign in</h2>
      <div className="field"><label className="field-label" htmlFor="ae">Email</label>
        <input id="ae" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div className="field"><label className="field-label" htmlFor="ap">Password</label>
        <input id="ap" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {err && <div className="banner error-banner">{err}</div>}
      <button type="submit" className="primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

function AdminList({ email }: { email: string }) {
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
        <div className="card-head"><h2>Admin</h2><LiveDot status={status} /></div>
        <p className="help">Signed in as {email} · <button type="button" className="link" onClick={() => void supabase!.auth.signOut()}>sign out</button></p>
        <input type="search" placeholder="Filter by player or restaurant" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="check"><input type="checkbox" checked={onlyExcluded} onChange={(e) => setOnlyExcluded(e.target.checked)} /> Only show excluded</label>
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
            {v.excluded && <div className="help">Whole visit excluded: none of its dumplings count.</div>}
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
      {busy ? '…' : excluded ? '✗ Excluded' : '✓ Counted'}
    </button>
  );
}
