import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { DUMPLING_FIELDS, EXTRA_RATINGS, FINAL_EMOJI, VISIT_FIELDS } from '../config/fields';
import { COMPLETION_COLS, challengeOf, crownTier, loadChallenges, type Challenge, type Completion, type CrownTier, type Standing } from '../lib/bingo';
import { debugLog } from '../lib/debug';
import { blurKey, type FormValues } from '../lib/formModel';
import { timeAgo, useLiveRefresh, type LiveStatus } from '../lib/live';
import { supabase } from '../lib/supabase';
import { VISIT_SELECT, type EntryRow, type LeaderRow, type VisitRow } from '../lib/types';
import { BoardViewer, PinLine, SquareEditForm } from './Bingo';
import { DumplingForm, type EditSeed } from './DumplingForm';
import { Photo } from './Photo';
import { Md } from './Md';
import { CrownFor } from './Crown';
import { PostSocial } from './Social';
import { COMMENT_COLS, postKey, REACTION_COLS, SOCIAL_TABLES, type PostComment, type PostReaction } from '../lib/social';
import { RANK_SCALE_MIN, STOMACH_TIERS, stomachTier, tierMin } from '../config/ranks';

const FEED_LIMIT = 60;
const FEED_TABLES = ['restaurant_visits', 'dumpling_entries', 'bingo_completions', 'bingo_boards', 'bingo_challenges', 'players', ...SOCIAL_TABLES];

export function LiveDot({ status }: { status: LiveStatus }) {
  const text = status === 'live' ? 'live' : status === 'connecting' ? 'connecting…' : 'offline, refreshing every 30s';
  return <span className={`live-dot ${status}`}>● {text}</span>;
}

/** Admin toggle with the A0 "exactly one row changed" check. */
export async function setExcluded(table: string, id: string, next: boolean): Promise<string | null> {
  const { data, error } = await supabase!.from(table).update({ excluded: next }).eq('id', id).select('id, excluded');
  debugLog('admin.toggle', { table, id, next, rows: data?.length, error: error?.message });
  if (error) return error.message;
  if (data?.length !== 1) return `Update affected ${data?.length ?? 0} rows (expected 1). Are you still an admin?`;
  return null;
}

// ---------------------------------------------------------------------
// Leaderboards
// Collapsed: two half-width cards side by side, top 3 each, long names ellipsized.
// Tapping a card expands THAT board to full width with every player and extra
// columns; only one is open at a time (local UI state, not in the URL).
// ---------------------------------------------------------------------
const TOP_N = 3;
type Board = 'dumplings' | 'rank' | 'bingo';

interface RankRow {
  key: string; name: string; me: boolean; onClick?: () => void;
  crown?: CrownTier | null;  // 👑 silver/gold (bingo board only)
  sort: number[];   // ranking key (ties share a rank)
  short: string;    // score shown in the collapsed card
  cells: string[];  // extra columns in the expanded view
  sub?: string;     // optional second line in the expanded view
}
interface Col { label: string; width: string }

function rank<T extends { sort: number[] }>(rows: T[]): (T & { rank: number })[] {
  let prev = '';
  let r = 0;
  return rows.map((row, i) => {
    const k = row.sort.join(',');
    if (k !== prev) { r = i + 1; prev = k; }
    return { ...row, rank: r };
  });
}
const medal = (r: number) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : String(r));

function LeaderCard({ board, title, rows, cols, open, onToggle, loading, empty, hint, controls }: {
  board: Board; title: string; rows: RankRow[]; cols: Col[]; open: boolean; onToggle: () => void;
  loading?: boolean; empty: string; hint?: string; controls?: ReactNode;
}) {
  const ranked = rank(rows);
  const body = loading ? <p className="help">Loading…</p> : rows.length === 0 ? <p className="help">{empty}</p> : null;
  if (!open) {
    // The whole collapsed card is one big tap target that expands it.
    return (
      <section className="card lb-card" data-board={board} role="button" tabIndex={0} aria-expanded={false}
        onClick={onToggle} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}>
        <div className="lb-head"><h2>{title}</h2><span className="lb-more">▸ more</span></div>
        {body ?? (
          <ol className="leaders compact">
            {ranked.slice(0, TOP_N).map((r) => (
              <li key={r.key} className={r.me ? 'me' : ''}>
                <span className="rank">{medal(r.rank)}</span>
                <span className="who" title={r.name}><CrownFor tier={r.crown} /><span className="who-name">{r.name}</span></span>
                <span className="score">{r.short}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  }
  // rem, not em: the header row uses a smaller font, and em widths would shrink its columns out of line.
  const grid = { gridTemplateColumns: `2rem minmax(0, 1fr) ${cols.map((c) => c.width).join(' ')}` };
  return (
    <section className="card lb-card open" data-board={board}>
      <button type="button" className="lb-head" aria-expanded onClick={onToggle}>
        <h2>{title}</h2><span className="lb-more">▾ less</span>
      </button>
      {controls}
      {body ?? (
        <>
          <div className="lb-full">
            <div className="lb-row lb-th" style={grid}>
              <span>#</span><span>Player</span>{cols.map((c) => <span key={c.label} className="num-col">{c.label}</span>)}
            </div>
            <ol className="lb-rows">
              {ranked.map((r) => (
                <li key={r.key} className={`lb-row ${r.me ? 'me' : ''} ${r.onClick ? 'tappable' : ''}`} style={grid} onClick={r.onClick}>
                  <span className="rank">{medal(r.rank)}</span>
                  <span className="who" title={r.name}><CrownFor tier={r.crown} /><span className="who-name">{r.name}{r.me && ' (you)'}</span></span>
                  {r.cells.map((c, i) => <span key={i} className="num-col">{c}</span>)}
                  {r.sub && <span className="lb-sub">{r.sub}</span>}
                </li>
              ))}
            </ol>
          </div>
          {hint && <p className="help">{hint}</p>}
        </>
      )}
    </section>
  );
}

const shortTime = (s: string | null) => (s
  ? new Date(s).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  : '—');

// ---------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------
type Item = { kind: 'visit'; at: string; v: VisitRow } | { kind: 'square'; at: string; c: Completion };

export function Feed({ playerId, admin, onEdited }: {
  playerId: string | null;
  admin?: boolean;
  onEdited?: () => void;
}) {
  const [leaders, setLeaders] = useState<LeaderRow[] | null>(null);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [visits, setVisits] = useState<VisitRow[] | null>(null);
  const [visitScores, setVisitScores] = useState<Map<string, number>>(new Map());
  const [squares, setSquares] = useState<Completion[]>([]);
  const [challenges, setChallenges] = useState<Map<number, Challenge>>(new Map());
  const [comments, setComments] = useState<PostComment[]>([]);
  const [reactions, setReactions] = useState<PostReaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'visit' | 'square'>('all');
  const [person, setPerson] = useState<string | null>(null); // player's own feed
  const [viewing, setViewing] = useState<Standing | null>(null);
  const [editing, setEditing] = useState<VisitRow | null>(null);
  const [editingSquare, setEditingSquare] = useState<Completion | null>(null);
  const editVisit = (v: VisitRow) => { debugLog('feed.edit.open', { kind: 'visit', id: v.id }); setEditing(v); };
  const editSquare = (c: Completion) => { debugLog('feed.edit.open', { kind: 'square', id: c.id, position: c.position }); setEditingSquare(c); };
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [openBoard, setOpenBoard] = useState<Board | null>(null);
  const toggleBoard = (b: Board) => {
    const next = openBoard === b ? null : b;
    debugLog(next ? 'lb.expand' : 'lb.collapse', { board: b, was: openBoard });
    setOpenBoard(next);
  };
  // Picking a player in the expanded list filters the feed below: scroll to it so the change is visible.
  const showPerson = (id: string) => {
    setPerson(id);
    debugLog('lb.person', { player: id });
    requestAnimationFrame(() => document.querySelector('.feed-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const load = useCallback(async () => {
    if (!supabase) return;
    const [lb, st, pl, vs, sq, ch, sc, cm, rx] = await Promise.all([
      supabase.from('leaderboard').select('*'),
      supabase.from('bingo_standings').select('*'),
      supabase.from('players').select('id, nickname'),
      supabase.from('restaurant_visits').select(VISIT_SELECT).order('created_at', { ascending: false }).limit(FEED_LIMIT),
      supabase.from('bingo_completions').select(COMPLETION_COLS).eq('retracted', false).order('completed_at', { ascending: false }).limit(FEED_LIMIT),
      loadChallenges(),
      supabase.from('visit_scores').select('visit_id, scored'),
      // 015: RLS already hides deleted comments, denied ones (except from admins) and inactive reactions.
      supabase.from('post_comments').select(COMMENT_COLS).order('created_at').limit(5000),
      supabase.from('post_reactions').select(REACTION_COLS).limit(20000),
    ]);
    const err = lb.error ?? st.error ?? pl.error ?? vs.error ?? sq.error ?? sc.error ?? cm.error ?? rx.error;
    if (err) { setError(err.message); throw new Error(err.message); }
    setError(null);
    setLeaders(lb.data as LeaderRow[]);
    setStandings(st.data as Standing[]);
    setNames(new Map((pl.data as { id: string; nickname: string }[]).map((p) => [p.id, p.nickname])));
    setVisits(vs.data as unknown as VisitRow[]);
    setSquares(sq.data as Completion[]);
    setChallenges(ch);
    setVisitScores(new Map((sc.data as { visit_id: string; scored: number }[]).map((r) => [r.visit_id, r.scored])));
    setComments(cm.data as PostComment[]);
    setReactions(rx.data as PostReaction[]);
  }, []);
  const status = useLiveRefresh(load, admin ? 'adminfeed' : 'feed', FEED_TABLES);

  const deny = async (table: string, id: string, next: boolean) => {
    setPending((p) => new Set(p).add(id));
    setError(await setExcluded(table, id, next));
    await load().catch(() => {});
    setPending((p) => { const n = new Set(p); n.delete(id); return n; });
  };

  const boardById = useMemo(() => new Map(standings.map((s) => [s.board_id, s])), [standings]);
  // 👑 Completionist (014): players with a current blackout on a board that isn't denied.
  const crowned = useMemo(() => new Map(standings.map((s) => [s.player_id, crownTier(s, challenges)])), [standings, challenges]);
  const crownOf = (id: string) => crowned.get(id) ?? null;
  const entryById = useMemo(() => {
    const m = new Map<string, { e: EntryRow; v: VisitRow }>();
    for (const v of visits ?? []) for (const e of v.dumpling_entries) m.set(e.id, { e, v });
    return m;
  }, [visits]);
  const nameOf = (id: string, fallback = '?') => names.get(id) ?? fallback;
  // 015: comments (oldest first) and reactions, grouped by post.
  const social = useMemo(() => {
    const c = new Map<string, PostComment[]>();
    const r = new Map<string, PostReaction[]>();
    for (const x of comments) { const k = postKey(x); c.set(k, [...(c.get(k) ?? []), x]); }
    for (const x of reactions) { const k = postKey(x); r.set(k, [...(r.get(k) ?? []), x]); }
    return { c, r };
  }, [comments, reactions]);
  const socialFor = (post: { visit_id: string } | { completion_id: string }) => {
    const k = postKey(post);
    return <PostSocial post={post} comments={social.c.get(k) ?? []} reactions={social.r.get(k) ?? []} playerId={playerId} admin={admin}
      nameOf={(id) => nameOf(id)} onChanged={() => load().catch(() => {})} onDeny={deny} pending={pending} />;
  };
  // Dumpling XP (X1): +1 per dumpling eaten, no per-restaurant cap; scale = max(30, top XP) (X2).
  // The leaderboard SCORE (scored dumplings, max 3 per restaurant) is separate: see dumplingRows.
  const totals = useMemo(() => new Map((leaders ?? []).map((r) => [r.player_id, r.total_dumplings])), [leaders]);
  const scoreOf = (id: string) => (leaders ?? []).find((r) => r.player_id === id)?.score ?? 0;
  const rankMax = Math.max(RANK_SCALE_MIN, ...totals.values());
  const rankOf = (id: string): Rank => ({ value: totals.get(id) ?? 0, max: rankMax });

  // ---- leaderboards
  // Ranked by score only (scored dumplings, max 3 per restaurant).
  const t = (s: string | null) => (s ? new Date(s).getTime() : 9e15);
  // Lexicographic on `sort` (lower first), then name for display only. Rows with identical `sort` share a rank (rank()).
  const bySort = (a: RankRow, b: RankRow) => {
    for (let i = 0; i < a.sort.length; i++) if (a.sort[i] !== b.sort[i]) return a.sort[i] - b.sort[i];
    return a.name.localeCompare(b.name);
  };
  // Score ranking (LB-S): most scored dumplings; then most XP (total eaten); then earliest to get there
  // (last_counted_at = time of their latest counted dumpling).
  const dumplingRows: RankRow[] = (leaders ?? [])
    .filter((r) => r.score > 0)
    .map((r) => ({
      key: r.player_id, name: r.nickname, me: r.player_id === playerId, onClick: () => showPerson(r.player_id),
      sort: [-r.score, -r.total_dumplings, t(r.last_counted_at)], short: String(r.score), cells: [String(r.score)],
    }))
    .sort(bySort);
  // Rank ranking (LB-R): most Dumpling XP (every counted dumpling, no per-restaurant cap) = highest stomach title first;
  // then earliest to get there (last_counted_at). Same title scale as everywhere else (rankMax).
  const xpRows: RankRow[] = (leaders ?? [])
    .filter((r) => r.total_dumplings > 0)
    .map((r) => ({
      key: r.player_id, name: r.nickname, me: r.player_id === playerId, onClick: () => showPerson(r.player_id),
      sort: [-r.total_dumplings, t(r.last_counted_at)], short: String(r.total_dumplings),
      cells: [stomachTier(r.total_dumplings, rankMax).tier.name, String(r.total_dumplings)],
    }))
    .sort(bySort);
  const bingoRows: RankRow[] = standings
    .filter((s) => !s.excluded && s.completed > 0)
    .map((s) => ({
      key: s.board_id, name: s.nickname, me: s.player_id === playerId, onClick: () => setViewing(s), crown: crownTier(s, challenges),
      short: s.blackout_at ? (s.extras > 0 ? `⬛ +${s.extras}` : '⬛ 16/16') : s.bingos > 0 ? `${s.bingos} bingo${s.bingos === 1 ? '' : 's'}` : `${s.completed}/16`,
      cells: [s.blackout_at ? '⬛' : String(s.bingos), s.extras > 0 ? `${s.completed}+${s.extras}` : `${s.completed}/16`],
      sub: `1st bingo ${shortTime(s.first_bingo_at)} · blackout ${shortTime(s.blackout_at)}${s.extras > 0 ? ` · +${s.extras} bonus` : ''}`,
      // Bingo ranking (LB-B): most rows (bingos); then most squares; then most bonus challenges (014);
      // then earliest to get there (latest counted square or bonus; for a plain blackout, the blackout time).
      // A blackout has the most rows and squares possible, so blackouts rank first.
      sort: [-s.bingos, -s.completed, -s.extras,
        s.extras > 0 ? Math.max(t(s.last_at), t(s.extras_last_at)) : t(s.last_at)],
    }))
    .sort(bySort);

  // ---- merged feed
  const ql = q.trim().toLowerCase();
  const items: Item[] = [
    ...(kind !== 'square' ? (visits ?? []).map((v): Item => ({ kind: 'visit', at: v.created_at, v })) : []),
    ...(kind !== 'visit' ? squares.filter((c) => boardById.has(c.board_id)).map((c): Item => ({ kind: 'square', at: c.completed_at, c })) : []),
  ]
    .filter((it) => !person || (it.kind === 'visit' ? it.v.player_id : it.c.player_id) === person)
    .filter((it) => {
      if (!ql) return true;
      if (it.kind === 'visit') {
        const v = it.v;
        return [nameOf(v.player_id, v.nickname), v.restaurant_name, v.location_text ?? '', ...v.dumpling_entries.map((e) => e.name)]
          .some((s) => s.toLowerCase().includes(ql));
      }
      const b = boardById.get(it.c.board_id)!;
      return [nameOf(it.c.player_id), challenges.get(challengeOf(it.c, b.numbers))?.text ?? ''].some((s) => s.toLowerCase().includes(ql));
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      {error && <div className="banner error-banner">Couldn't load: {error}</div>}

      {/* Admin view = moderation only: just the posts, no leaderboards. */}
      {!admin && <div className={`lb-grid ${openBoard ? 'has-open' : ''}`}>
        <LeaderCard board="dumplings" title="🥟 Dumplings" rows={dumplingRows} open={openBoard === 'dumplings'} onToggle={() => toggleBoard('dumplings')}
          loading={leaders === null} empty="No dumplings yet. Be the first!" hint="Score = dumplings eaten, max 3 per restaurant. Tap a player to see their posts."
          cols={[{ label: 'Score', width: '3.6rem' }]} />
        <LeaderCard board="rank" title="🏅 Rank" rows={xpRows} open={openBoard === 'rank'} onToggle={() => toggleBoard('rank')}
          loading={leaders === null} empty="No dumplings yet. Be the first!"
          hint={`Dumpling XP = every dumpling eaten (no per-restaurant cap). Titles scale to ${rankMax} XP. Tap a player to see their posts.`}
          cols={[{ label: 'Title', width: '6.4rem' }, { label: 'XP', width: '2.8rem' }]} />
        <LeaderCard board="bingo" title="🎯 Bingo" rows={bingoRows} open={openBoard === 'bingo'} onToggle={() => toggleBoard('bingo')}
          empty="No bingo squares yet." hint="Tap a player to see their board."
          cols={[{ label: 'Bingos', width: '3.8rem' }, { label: 'Squares', width: '4.4rem' }]} />
      </div>}

      <div className="feed-title">
        <h2 className="section-title">{person ? <>{nameOf(person)}'s feed<CrownFor tier={crownOf(person)} /></> : 'Feed'}</h2>
        <LiveDot status={status} />
      </div>
      {person && (
        <section className="card person-card">
          <div className="card-head">
            <strong><CrownFor tier={crownOf(person)} />🥟 {rankOf(person).value} XP · {stomachTier(rankOf(person).value, rankMax).tier.name} · Score {scoreOf(person)}</strong>
            <button type="button" className="link" onClick={() => setPerson(null)}>← everyone</button>
          </div>
          <div className="help">Dumpling XP: +1 per dumpling eaten (denied ones don't count). Titles scale to {rankMax}: 30, or the top eater's XP if higher. Score only counts 3 per restaurant.</div>
          {(() => { const t = stomachTier(rankOf(person).value, rankMax); return <div className="help tier-next">{t.next ? `${t.toNext} XP more to ${t.next.name}` : 'Top stomach capacity reached. Yes.'}</div>; })()}
          <TierLadder value={rankOf(person).value} scale={rankMax} />
        </section>
      )}
      <div className="feed-filters">
        <input type="search" placeholder="Search players, restaurants, dumplings, challenges" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg">
          <button type="button" className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>All</button>
          <button type="button" className={kind === 'visit' ? 'on' : ''} onClick={() => setKind('visit')}>🥟 Dumplings</button>
          <button type="button" className={kind === 'square' ? 'on' : ''} onClick={() => setKind('square')}>🎯 Bingo</button>
        </div>
      </div>

      {visits === null ? <p className="help">Loading…</p> : items.length === 0 ? <p className="help">Nothing here yet.</p> :
        items.map((it) => it.kind === 'visit' ? (
          <VisitPost key={`v-${it.v.id}`} v={it.v} scored={visitScores.get(it.v.id)} name={nameOf(it.v.player_id, it.v.nickname)} rank={rankOf(it.v.player_id)} crown={crownOf(it.v.player_id)} mine={it.v.player_id === playerId}
            admin={admin} pending={pending} onDeny={deny} onEdit={() => editVisit(it.v)} onPerson={() => setPerson(it.v.player_id)}
            social={socialFor({ visit_id: it.v.id })} />
        ) : (
          <SquarePost key={`c-${it.c.id}`} c={it.c} name={nameOf(it.c.player_id)} rank={rankOf(it.c.player_id)} crown={crownOf(it.c.player_id)} board={boardById.get(it.c.board_id)!}
            challenges={challenges} linked={it.c.dumpling_entry_id ? entryById.get(it.c.dumpling_entry_id) : undefined}
            mine={it.c.player_id === playerId} admin={admin} pending={pending} onDeny={deny} onPerson={() => setPerson(it.c.player_id)}
            onEdit={() => editSquare(it.c)} social={socialFor({ completion_id: it.c.id })} />
        ))}

      {viewing && <BoardViewer standing={viewing} challenges={challenges} onClose={() => setViewing(null)} />}
      {editing && playerId && (() => {
        const seed = toEditSeed(editing);
        return (
          <div className="sheet-backdrop" onClick={() => setEditing(null)}>
            <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit entry">
              <div className="card-head"><h2>{seed.denied ? '✏️ Edit & resubmit' : '✏️ Edit post'}</h2><button type="button" className="link" onClick={() => setEditing(null)}>close</button></div>
              <p className="help">{seed.denied
                ? 'Fix what the hosts flagged. Resubmitting counts it again (they can deny it again).'
                : 'Change anything and save. Your post keeps its place in the feed and is marked "edited".'}</p>
              <DumplingForm playerId={playerId} disabled={false}
                edit={seed}
                onCancel={() => setEditing(null)}
                onSubmitted={(id) => { debugLog('feed.edit.saved', { kind: 'visit', id }); setEditing(null); void load(); onEdited?.(); }} />
            </div>
          </div>
        );
      })()}
      {editingSquare && playerId && (
        <div className="sheet-backdrop" onClick={() => setEditingSquare(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit bingo square">
            <div className="card-head"><h2>✏️ Edit bingo #{challengeOf(editingSquare, boardById.get(editingSquare.board_id)?.numbers ?? []) ?? ''}</h2>
              <button type="button" className="link" onClick={() => setEditingSquare(null)}>close</button></div>
            <SquareEditForm playerId={playerId} completion={editingSquare} onCancel={() => setEditingSquare(null)}
              onSaved={() => { debugLog('feed.edit.saved', { kind: 'square', id: editingSquare.id }); setEditingSquare(null); void load(); onEdited?.(); }} />
          </div>
        </div>
      )}
    </>
  );
}

function toEditSeed(v: VisitRow): EditSeed {
  const fromRow = (fields: typeof VISIT_FIELDS, row: Record<string, unknown>, extras: Record<string, unknown>): FormValues => {
    const out: FormValues = {};
    for (const f of fields) {
      const raw = f.storage === 'column' ? row[f.key] : extras?.[f.key];
      out[f.key] = f.type === 'rating' ? (typeof raw === 'number' ? raw : null)
        : f.type === 'photo' ? ((raw as string) ?? null)
          : raw === null || raw === undefined ? '' : String(raw);
    }
    return out;
  };
  const entries = v.dumpling_entries.filter((e) => !e.replaced);
  const withBlur = (vals: FormValues, row: { photo_blur?: boolean }) => ({ ...vals, [blurKey('photo_path')]: !!row.photo_blur });
  return {
    visitId: v.id,
    denied: v.excluded || entries.some((e) => e.excluded),
    visit: withBlur(fromRow(VISIT_FIELDS, v as unknown as Record<string, unknown>, v.extras ?? {}), v),
    coords: v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null,
    dumplings: entries.map((e) => ({
      values: withBlur(fromRow(DUMPLING_FIELDS, e as unknown as Record<string, unknown>, e.extras ?? {}), e),
      replacesEntryId: e.id, // 011 D3: its bingo squares follow the edited row
    })),
  };
}

// ---------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------
function Avatar({ name }: { name: string }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return <div className="avatar" style={{ background: `hsl(${h} 70% 85%)`, color: `hsl(${h} 50% 30%)` }}>{[...name][0]?.toUpperCase() ?? '?'}</div>;
}

interface Rank { value: number; max: number }

/** Player's dumpling XP: one step per counted dumpling eaten, out of max(30, top player's XP), plus their stomach-capacity title. */
/** Feed: the player's stomach-capacity title and total dumplings eaten (no XP bar; the bar lives in the header chip). */
function RankBar({ value, max }: Rank) {
  const { tier } = stomachTier(value, max);
  return (
    <span className="rankbar" title={`Stomach capacity: ${tier.name} · ${value} dumpling${value === 1 ? '' : 's'} eaten`}>
      <span className="rank-tier">{tier.name}</span>
      <span className="rankbar-num">🥟 {value}</span>
    </span>
  );
}

/** The whole stomach-capacity ladder, with the player's current title highlighted. */
function TierLadder({ value, scale }: { value: number; scale: number }) {
  const { tier } = stomachTier(value, scale);
  return (
    <details className="tier-ladder">
      <summary>Stomach capacity ranks</summary>
      <p className="help">Scaled to {scale} XP: {RANK_SCALE_MIN}, or the top eater's XP once someone passes it. Titles shift as the top eater eats more.</p>
      <ol>
        {STOMACH_TIERS.map((t) => (
          <li key={t.name} className={t === tier ? 'on' : value >= tierMin(t, scale) ? 'done' : ''}><span>{t.name}</span><span className="help">{tierMin(t, scale)}+</span></li>
        ))}
      </ol>
    </details>
  );
}

function DenyBtn({ denied, busy, onClick }: { denied: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`toggle ${denied ? 'off' : 'on'}`} disabled={busy} onClick={onClick}>
      {busy ? '…' : denied ? '✓ Approve' : '✗ Deny'}
    </button>
  );
}

function Ratings({ e }: { e: EntryRow }) {
  const parts = EXTRA_RATINGS.filter((f) => typeof e.extras?.[f.key] === 'number')
    .map((f) => <span key={f.key} title={f.label} className="rate-chip">{f.emoji}{String(e.extras[f.key])}</span>);
  return (
    <div className="ratings">
      <span className={`final ${e.final_rating === 5 ? 'gold' : ''}`} title={`Final rating ${e.final_rating}/5`}>
        {e.final_rating === 5 ? '🌟 5/5' : `${FINAL_EMOJI.repeat(e.final_rating)}`}
      </span>
      {parts}
    </div>
  );
}

function VisitPost({ v, scored, name, rank, crown, mine, admin, pending, onDeny, onEdit, onPerson, social }: {
  v: VisitRow; scored: number | undefined; name: string; rank: Rank; crown: CrownTier | null; mine: boolean; admin?: boolean; pending: Set<string>;
  onDeny: (table: string, id: string, next: boolean) => void; onEdit: () => void; onPerson: () => void; social: ReactNode;
}) {
  const entries = v.dumpling_entries.filter((e) => !e.replaced);
  const counted = v.excluded ? [] : entries.filter((e) => !e.excluded);
  const total = counted.reduce((s, e) => s + e.count, 0);
  const anyDenied = v.excluded || entries.some((e) => e.excluded);
  return (
    <article className={`post ${v.excluded ? 'denied' : ''}`}>
      <button type="button" className="avatar-btn" onClick={onPerson}><Avatar name={name} /></button>
      <div className="post-body">
        <div className="post-head">
          <button type="button" className="name-btn" onClick={onPerson}>{name}</button><CrownFor tier={crown} /> <RankBar {...rank} /> <span className="help">· {timeAgo(v.created_at)}{v.edited_at ? ' · edited' : ''}</span>
          {admin && <DenyBtn denied={v.excluded} busy={pending.has(v.id)} onClick={() => onDeny('restaurant_visits', v.id, !v.excluded)} />}
        </div>
        <div className="post-text">
          ate <strong>{v.excluded ? entries.reduce((s, e) => s + e.count, 0) : total}</strong> dumpling{total === 1 ? '' : 's'} at <strong>{v.restaurant_name}</strong>
          {v.location_text && <span className="help"> · {v.location_text}</span>}
          {/* Score share of this visit (010 S2). No row = nothing counted (denied), so no chip. */}
          {scored !== undefined && (
            <span className={`scored-chip ${scored === 0 ? 'zero' : ''}`} title="Max 3 scored dumplings per restaurant, per player">
              {scored === 0 ? '0 scored · already 3 here' : `+${scored} scored`}
            </span>
          )}
        </div>
        {v.excluded && <div className="denied-tag">✗ Denied by the hosts</div>}
        {v.notes && <p className="post-note">{v.notes}</p>}
        {v.photo_path && <Photo path={v.photo_path} className="feed-photo" blur={v.photo_blur} />}
        <ul className="feed-entries">
          {entries.map((e) => {
            return (
              <li key={e.id} className={e.excluded ? 'denied' : ''}>
                {e.photo_path ? <Photo path={e.photo_path} blur={e.photo_blur} /> : <div className="no-photo">🥟</div>}
                <div className="grow">
                  <div className="strike"><strong>{e.name}</strong> × {e.count}</div>
                  <Ratings e={e} />
                  {e.notes && <div className="help">{e.notes}</div>}
                  {e.excluded && !v.excluded && <div className="denied-tag">✗ Denied</div>}
                </div>
                {admin && !v.excluded && <DenyBtn denied={e.excluded} busy={pending.has(e.id)} onClick={() => onDeny('dumpling_entries', e.id, !e.excluded)} />}
              </li>
            );
          })}
        </ul>
        {mine && <button type="button" className="secondary" onClick={onEdit}>{anyDenied ? '✏️ Edit & resubmit' : '✏️ Edit'}</button>}
        {social}
      </div>
    </article>
  );
}

function SquarePost({ c, name, rank, crown, board, challenges, linked, mine, admin, pending, onDeny, onPerson, onEdit, social }: {
  c: Completion; name: string; rank: Rank; crown: CrownTier | null; board: Standing; challenges: Map<number, Challenge>;
  linked?: { e: EntryRow; v: VisitRow }; mine: boolean; admin?: boolean; pending: Set<string>;
  onDeny: (table: string, id: string, next: boolean) => void; onPerson: () => void; onEdit: () => void; social: ReactNode;
}) {
  const n = challengeOf(c, board.numbers);
  const bonus = c.challenge_number !== null;
  // 013 A2: a square's attached dumpling never affects whether the square counts.
  const denied = c.excluded || board.excluded;
  return (
    <article className={`post square ${denied ? 'denied' : ''}`}>
      <button type="button" className="avatar-btn" onClick={onPerson}><Avatar name={name} /></button>
      <div className="post-body">
        <div className="post-head">
          <button type="button" className="name-btn" onClick={onPerson}>{name}</button><CrownFor tier={crown} /> <RankBar {...rank} /> <span className="help">· {timeAgo(c.completed_at)}</span>
          {/* Whole-board denial is no longer offered; a board denied earlier can still be approved from any of its squares. */}
          {admin && (board.excluded
            ? <DenyBtn denied busy={pending.has(board.board_id)} onClick={() => onDeny('bingo_boards', board.board_id, false)} />
            : <DenyBtn denied={c.excluded} busy={pending.has(c.id)} onClick={() => onDeny('bingo_completions', c.id, !c.excluded)} />)}
        </div>
        <div className="post-text strike">{bonus ? '👑 completed bonus challenge' : '🎯 completed bingo'} <strong>#{n}</strong>: <Md text={challenges.get(n)?.text ?? ''} inline /></div>
        {linked && <div className="help">with 🥟 {linked.e.name} at {linked.v.restaurant_name}</div>}
        {denied && (
          <div className="denied-tag">
            ✗ Denied{board.excluded ? ' (whole board)' : ''}
            {mine && !board.excluded && <> · <a href="#bingo">resubmit on your board</a></>}
          </div>
        )}
        {c.note && <p className="post-note">{c.note}</p>}
        <PinLine c={c} />
        {c.photo_path && <Photo path={c.photo_path} className="feed-photo" blur={c.photo_blur} />}
        {/* E2: own, counted squares: photo / note (and the attached dumpling, from the Bingo tab). */}
        {mine && !denied && (
          <button type="button" className="secondary" onClick={onEdit}>✏️ Edit</button>
        )}
        {social}
      </div>
    </article>
  );
}
