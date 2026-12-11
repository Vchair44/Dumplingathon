import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  COMPLETION_COLS, clock, completeLines, countedPositions, createBoard, loadChallenges, markSquare, unmarkSquare,
  type Board, type Completion, type Standing,
} from '../lib/bingo';
import { debugLog } from '../lib/debug';
import { timeAgo, useLiveRefresh } from '../lib/live';
import { getUploadsInFlight, subscribeUploads } from '../lib/photos';
import { photoUrl, supabase } from '../lib/supabase';
import type { AppState } from '../lib/appState';
import { LiveDot } from './Board';
import { FrozenNotice } from './Home';
import { PhotoInput } from './PhotoInput';

const BINGO_TABLES = ['bingo_boards', 'bingo_completions', 'bingo_challenges'];

export function Bingo({ playerId, nickname, nickOk, app }: { playerId: string; nickname: string; nickOk: boolean; app: AppState }) {
  const [tab, setTab] = useState<'mine' | 'standings'>('mine');
  return (
    <>
      <div className="seg">
        <button type="button" className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>My board</button>
        <button type="button" className={tab === 'standings' ? 'on' : ''} onClick={() => setTab('standings')}>Standings</button>
      </div>
      {tab === 'mine' ? <MyBoard playerId={playerId} nickname={nickname} nickOk={nickOk} app={app} /> : <Standings playerId={playerId} />}
    </>
  );
}

// ---------------------------------------------------------------------
// Grid (shared by my board and viewing others)
// ---------------------------------------------------------------------
function BingoGrid({ numbers, completions, challenges, onTap }: {
  numbers: number[];
  completions: Completion[];
  challenges: Map<number, string>;
  onTap?: (position: number) => void;
}) {
  const counted = countedPositions(completions);
  const inLine = new Set(completeLines(counted).flat());
  const byPos = new Map(completions.map((c) => [c.position, c]));
  return (
    <div className="bingo-grid">
      {numbers.map((n, pos) => {
        const c = byPos.get(pos);
        const state = c && !c.retracted ? (c.excluded ? 'rejected' : 'done') : 'open';
        return (
          <button key={pos} type="button" disabled={!onTap}
            className={`sq ${state} ${inLine.has(pos) ? 'line' : ''}`}
            onClick={() => onTap?.(pos)}>
            <span className="sq-num">#{n}</span>
            <span className="sq-text">{challenges.get(n) ?? '…'}</span>
            {state === 'done' && <span className="sq-mark">{c?.photo_path ? '📷' : '✓'}</span>}
            {state === 'rejected' && <span className="sq-mark">✗</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------
// My board
// ---------------------------------------------------------------------
function MyBoard({ playerId, nickname, nickOk, app }: { playerId: string; nickname: string; nickOk: boolean; app: AppState }) {
  const [board, setBoard] = useState<Board | null | undefined>(undefined); // undefined = loading, null = none yet
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [standing, setStanding] = useState<Standing | null>(null);
  const [challenges, setChallenges] = useState<Map<number, string>>(new Map());
  const [open, setOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [b, ch] = await Promise.all([
      supabase.from('bingo_boards').select('*').eq('player_id', playerId).maybeSingle(),
      loadChallenges(),
    ]);
    if (b.error) throw new Error(b.error.message);
    setChallenges(ch);
    const brd = b.data as Board | null;
    setBoard(brd);
    if (!brd) return;
    const [c, s] = await Promise.all([
      supabase.from('bingo_completions').select(COMPLETION_COLS).eq('board_id', brd.id),
      supabase.from('bingo_standings').select('*').eq('board_id', brd.id).maybeSingle(),
    ]);
    if (c.error || s.error) throw new Error(c.error?.message ?? s.error?.message);
    setCompletions(c.data as Completion[]);
    setStanding(s.data as Standing | null);
  }, [playerId]);
  const status = useLiveRefresh(load, 'mybingo', BINGO_TABLES);

  const getBoard = async () => {
    setCreating(true);
    setError(null);
    try {
      await createBoard(playerId, nickname);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  if (board === undefined) return <p className="help">Loading…</p>;

  if (board === null && !app.live) return <FrozenNotice app={app} />;

  if (board === null) {
    return (
      <section className="card">
        <h2>🎯 Get your bingo board</h2>
        <p>You'll get a random 4×4 board of challenges. <strong>It's locked once created</strong>, so no rerolls.</p>
        {!nickOk && <p className="help">Enter your nickname above first.</p>}
        {error && <div className="banner error-banner">{error}</div>}
        <button type="button" className="primary wide" disabled={!nickOk || creating} onClick={() => void getBoard()}>
          {creating ? 'Dealing…' : 'Deal me a board'}
        </button>
      </section>
    );
  }

  const counted = countedPositions(completions);
  const lines = completeLines(counted);

  return (
    <>
      {!app.live && <FrozenNotice app={app} />}
      {board.excluded && <div className="banner error-banner">The hosts aren't counting this board right now.</div>}
      {celebrate && (
        <div className="banner celebrate" role="status">
          {celebrate} <button type="button" className="link" onClick={() => setCelebrate(null)}>dismiss</button>
        </div>
      )}
      <section className="card">
        <div className="card-head">
          <h2>My board</h2>
          <LiveDot status={status} />
        </div>
        <div className="bingo-stats">
          <span><strong>{counted.size}</strong>/16 squares</span>
          <span><strong>{lines.length}</strong> bingo{lines.length === 1 ? '' : 's'}</span>
          {standing?.first_bingo_at && <span>1st bingo {clock(standing.first_bingo_at)}</span>}
          {standing?.blackout_at && <span>⬛ Blackout {clock(standing.blackout_at)}</span>}
        </div>
        <BingoGrid numbers={board.numbers} completions={completions} challenges={challenges} onTap={app.live ? setOpen : undefined} />
        <p className="help">{app.live ? 'Tap a square to see the challenge and mark it done.' : 'Squares unlock when the game is live.'}</p>
      </section>

      {open !== null && (
        <SquareSheet
          playerId={playerId}
          position={open}
          number={board.numbers[open]}
          text={challenges.get(board.numbers[open]) ?? ''}
          completion={completions.find((c) => c.position === open && !c.retracted) ?? null}
          onClose={() => setOpen(null)}
          onChanged={async (marked) => {
            const before = lines.length;
            const beforeSquares = counted.size;
            await load().catch(() => {});
            if (marked) {
              // Celebrate using the client mirror of the line rules; server numbers show on next refresh.
              const after = completeLines(new Set([...counted, open]));
              if (beforeSquares + 1 === 16 && !counted.has(open)) setCelebrate('⬛⬛ BLACKOUT! ⬛⬛');
              else if (after.length > before) setCelebrate(after.length === 1 ? '🎉 BINGO! 🎉' : `🎉 BINGO #${after.length}! 🎉`);
            }
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function SquareSheet({ playerId, position, number, text, completion, onClose, onChanged }: {
  playerId: string;
  position: number;
  number: number;
  text: string;
  completion: Completion | null;
  onClose: () => void;
  onChanged: (marked: boolean) => Promise<void>;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmUnmark, setConfirmUnmark] = useState(false);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);

  const act = async (fn: () => Promise<unknown>, marked: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged(marked);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const p = photoUrl(completion?.photo_path);
  const row = Math.floor(position / 4) + 1;
  const col = (position % 4) + 1;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Challenge ${number}`}>
        <div className="card-head">
          <span className="help">Challenge #{number} · row {row}, col {col}</span>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        <p className="challenge-text">{text}</p>

        {completion && completion.excluded ? (
          <div className="banner error-banner">The hosts didn't count this square. Ask them if that's a mistake.</div>
        ) : completion ? (
          <>
            <div className="banner ok-banner">✓ Done at {clock(completion.completed_at)}</div>
            {p && <img className="feed-photo" src={p} alt="" />}
            {completion.note && <p className="help">{completion.note}</p>}
            <button type="button" className={confirmUnmark ? 'primary wide danger-bg' : 'secondary wide'} disabled={busy}
              onClick={() => (confirmUnmark ? void act(() => unmarkSquare(playerId, position), false) : setConfirmUnmark(true))}>
              {busy ? '…' : confirmUnmark ? 'Tap again to unmark' : 'Unmark this square'}
            </button>
          </>
        ) : (
          <>
            <div className="field">
              <span className="field-label">Proof photo <span className="opt">(optional)</span></span>
              <PhotoInput id={`bingo-photo-${position}`} playerId={playerId} value={photo} onChange={setPhoto} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="bingo-note">Note <span className="opt">(optional)</span></label>
              <textarea id="bingo-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button type="button" className="primary wide" disabled={busy || uploading > 0}
              onClick={() => void act(() => markSquare(playerId, position, photo, note), true)}>
              {busy ? 'Saving…' : uploading > 0 ? 'Waiting for photo…' : 'Mark complete ✓'}
            </button>
          </>
        )}
        {error && <div className="banner error-banner">{error}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Standings + view others' boards
// ---------------------------------------------------------------------
function Standings({ playerId }: { playerId: string }) {
  const [rows, setRows] = useState<Standing[] | null>(null);
  const [recent, setRecent] = useState<Completion[]>([]);
  const [challenges, setChallenges] = useState<Map<number, string>>(new Map());
  const [viewing, setViewing] = useState<Standing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [s, r, ch] = await Promise.all([
      supabase.from('bingo_standings').select('*'),
      supabase.from('bingo_completions')
        .select(COMPLETION_COLS)
        .eq('retracted', false).eq('excluded', false)
        .order('completed_at', { ascending: false }).limit(25),
      loadChallenges(),
    ]);
    if (s.error || r.error) {
      const msg = s.error?.message ?? r.error?.message ?? 'error';
      setError(msg);
      throw new Error(msg);
    }
    setError(null);
    setRows(s.data as Standing[]);
    setRecent(r.data as Completion[]);
    setChallenges(ch);
  }, []);
  const status = useLiveRefresh(load, 'bingostandings', BINGO_TABLES);

  if (viewing) {
    const fresh = rows?.find((r) => r.board_id === viewing.board_id) ?? viewing;
    return <BoardViewer standing={fresh} challenges={challenges} onBack={() => setViewing(null)} />;
  }

  const counted = (rows ?? []).filter((r) => !r.excluded);
  // Names/numbers for the feed come from standings (one row per board); excluded boards drop out.
  const byBoard = new Map(counted.map((r) => [r.board_id, r]));
  const recentShown = recent.filter((c) => byBoard.has(c.board_id)).slice(0, 20);
  // Order: blackouts first (earliest wins), then most bingos, then earliest first bingo, then most squares.
  const t = (s: string | null) => (s ? new Date(s).getTime() : Infinity);
  const sorted = [...counted].sort((a, b) =>
    t(a.blackout_at) - t(b.blackout_at) || b.bingos - a.bingos || t(a.first_bingo_at) - t(b.first_bingo_at) ||
    b.completed - a.completed || a.nickname.localeCompare(b.nickname));
  const milestones = counted.flatMap((r) => [
    ...(r.first_bingo_at ? [{ at: r.first_bingo_at, who: r.nickname, what: 'got their first BINGO 🎉', key: `${r.board_id}-b` }] : []),
    ...(r.blackout_at ? [{ at: r.blackout_at, who: r.nickname, what: 'got a BLACKOUT ⬛', key: `${r.board_id}-x` }] : []),
  ]).sort((a, b) => t(b.at) - t(a.at));

  return (
    <>
      {error && <div className="banner error-banner">Couldn't load: {error}</div>}
      <section className="card">
        <div className="card-head"><h2>🎯 Bingo standings</h2><LiveDot status={status} /></div>
        {rows === null ? <p className="help">Loading…</p> : sorted.length === 0 ? <p className="help">No boards yet.</p> : (
          <table className="standings">
            <thead><tr><th>Player</th><th>Sq</th><th>Bingos</th><th>1st bingo</th><th>Blackout</th></tr></thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.board_id} className={r.player_id === playerId ? 'me' : ''} onClick={() => setViewing(r)}>
                  <td className="who">{r.nickname}</td>
                  <td>{r.completed}</td>
                  <td>{r.bingos}</td>
                  <td>{clock(r.first_bingo_at)}</td>
                  <td>{clock(r.blackout_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="help">Tap a player to see their board.</p>
      </section>

      {milestones.length > 0 && (
        <section className="card">
          <h2>Milestones</h2>
          <ul className="plain">
            {milestones.map((m) => <li key={m.key}><strong>{m.who}</strong> {m.what} <span className="help">at {clock(m.at)}</span></li>)}
          </ul>
        </section>
      )}

      <h2 className="section-title">Latest squares</h2>
      {recentShown.length === 0 ? <p className="help">Nothing yet.</p> : (
        <ul className="feed-entries card">
          {recentShown.map((c) => {
            const b = byBoard.get(c.board_id)!;
            const n = b.numbers[c.position];
            const p = photoUrl(c.photo_path);
            return (
              <li key={c.id}>
                {p ? <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="" loading="lazy" /></a> : <div className="no-photo">🎯</div>}
                <div>
                  <div><strong>{b.nickname}</strong> completed #{n}</div>
                  <div className="help">{challenges.get(n)}</div>
                  <div className="help">{timeAgo(c.completed_at)}{c.note ? ` · ${c.note}` : ''}</div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function BoardViewer({ standing, challenges, onBack }: { standing: Standing; challenges: Map<number, string>; onBack: () => void }) {
  const [completions, setCompletions] = useState<Completion[] | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('bingo_completions').select(COMPLETION_COLS).eq('board_id', standing.board_id);
    if (error) throw new Error(error.message);
    setCompletions(data as Completion[]);
    debugLog('bingo.view_board', { board: standing.board_id, n: data.length });
  }, [standing.board_id]);
  useLiveRefresh(load, `viewboard-${standing.board_id}`, BINGO_TABLES);

  const done = (completions ?? []).filter((c) => !c.retracted && !c.excluded)
    .sort((a, b) => b.completed_at.localeCompare(a.completed_at));
  return (
    <>
      <button type="button" className="link" onClick={onBack}>← back to standings</button>
      <section className="card">
        <h2>{standing.nickname}'s board</h2>
        <div className="bingo-stats">
          <span><strong>{standing.completed}</strong>/16</span>
          <span><strong>{standing.bingos}</strong> bingos</span>
          {standing.first_bingo_at && <span>1st bingo {clock(standing.first_bingo_at)}</span>}
          {standing.blackout_at && <span>⬛ {clock(standing.blackout_at)}</span>}
        </div>
        {completions === null ? <p className="help">Loading…</p> :
          <BingoGrid numbers={standing.numbers} completions={completions} challenges={challenges} />}
      </section>
      {done.length > 0 && (
        <ul className="feed-entries card">
          {done.map((c) => {
            const p = photoUrl(c.photo_path);
            const n = standing.numbers[c.position];
            return (
              <li key={c.id}>
                {p ? <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="" loading="lazy" /></a> : <div className="no-photo">🎯</div>}
                <div>
                  <div><strong>#{n}</strong> {challenges.get(n)}</div>
                  <div className="help">{clock(c.completed_at)}{c.note ? ` · ${c.note}` : ''}</div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export { BingoGrid };
