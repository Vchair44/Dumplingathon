import { useCallback, useState, useSyncExternalStore } from 'react';
import type { AppState } from '../lib/appState';
import {
  BINGO_TABLES, COMPLETION_COLS, clock, completeLines, countedPositions, lockBoard, markSquare, unmarkSquare,
  type Challenge, type Completion, type MyBingo, type Standing,
} from '../lib/bingo';
import { debugLog } from '../lib/debug';
import { mapsLink, usePinDrop } from '../lib/geo';
import { useLiveRefresh } from '../lib/live';
import { getUploadsInFlight, subscribeUploads } from '../lib/photos';
import { photoUrl, supabase } from '../lib/supabase';
import { FrozenNotice } from './Home';
import { PhotoInput } from './PhotoInput';

// ---------------------------------------------------------------------
// Grid (shared: my board, other players' boards)
// ---------------------------------------------------------------------
export function BingoGrid({ numbers, completions, challenges, onTap, hidden }: {
  numbers: (number | null)[];
  completions: Completion[];
  challenges: Map<number, Challenge>;
  onTap?: (position: number) => void;
  hidden?: boolean; // setup preview: numbers only
}) {
  const counted = countedPositions(completions);
  const inLine = new Set(completeLines(counted).flat());
  const byPos = new Map(completions.map((c) => [c.position, c]));
  return (
    <div className="bingo-grid">
      {numbers.map((n, pos) => {
        if (n === null) return <div key={pos} className="sq empty" />;
        const c = byPos.get(pos);
        const ch = challenges.get(n);
        const state = c && !c.retracted ? (c.excluded ? 'rejected' : 'done') : 'open';
        return (
          <button key={pos} type="button" disabled={!onTap}
            className={`sq ${state} ${inLine.has(pos) ? 'line' : ''} ${hidden ? 'hidden-text' : ''}`}
            onClick={() => onTap?.(pos)}>
            <span className="sq-num">#{n}{!hidden && ch?.requires_dumpling ? ' 🥟' : ''}</span>
            {!hidden && <span className="sq-text">{ch?.text ?? '…'}</span>}
            {state === 'done' && <span className="sq-mark">{c?.photo_path ? '📷' : '✓'}</span>}
            {state === 'rejected' && <span className="sq-mark">✗</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------
// Bingo tab
// ---------------------------------------------------------------------
export function Bingo({ my, app, playerId, onLogForSquare }: {
  my: MyBingo;
  app: AppState;
  playerId: string;
  onLogForSquare: (position: number) => void;
}) {
  if (my.board === undefined) return <p className="help">Loading…</p>;
  if (my.board === null) return <BoardSetup my={my} app={app} />;
  return <PlayBoard my={my} app={app} playerId={playerId} onLogForSquare={onLogForSquare} />;
}

// ---------------------------------------------------------------------
// Setup: select / random / shuffle / lock in (B7)
// ---------------------------------------------------------------------
const PICKS_KEY = 'dumplingathon.bingoPicks';
const readPicks = (): number[] => { try { return JSON.parse(localStorage.getItem(PICKS_KEY) ?? '[]'); } catch { return []; } };
const savePicks = (p: number[]) => { try { localStorage.setItem(PICKS_KEY, JSON.stringify(p)); } catch { /* ignore */ } };
function shuffled<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function BoardSetup({ my, app }: { my: MyBingo; app: AppState }) {
  const available = [...my.challenges.values()].filter((c) => c.active).map((c) => c.number);
  const [picksRaw, setPicksRaw] = useState<number[]>(readPicks);
  const picks = picksRaw.filter((n) => available.includes(n)).slice(0, 16);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (p: number[]) => { setPicksRaw(p); savePicks(p); setConfirming(false); };
  const toggle = (n: number) => set(picks.includes(n) ? picks.filter((x) => x !== n) : picks.length < 16 ? [...picks, n] : picks);
  const random = () => set([...picks, ...shuffled(available.filter((n) => !picks.includes(n))).slice(0, 16 - picks.length)]);
  const lock = async () => {
    setBusy(true);
    setError(null);
    try {
      await lockBoard(picks);
      savePicks([]);
      await my.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const preview: (number | null)[] = [...picks, ...Array(16 - picks.length).fill(null)];

  return (
    <>
      {!app.live && <FrozenNotice app={app} />}
      <section className="card">
        <h2>🎯 Build your board</h2>
        <p className="help">Pick 16 of the {available.length} numbers (tap to select), or hit Random. Challenges stay secret until you lock in.</p>
        <BingoGrid numbers={preview} completions={[]} challenges={my.challenges} hidden />
        <div className="row-btns">
          <span><strong>{picks.length}</strong>/16</span>
          <button type="button" className="secondary" onClick={random} disabled={picks.length === 16}>🎲 Random</button>
          <button type="button" className="secondary" onClick={() => set(shuffled(picks))} disabled={picks.length < 2}>🔀 Shuffle</button>
          <button type="button" className="link" onClick={() => set([])} disabled={picks.length === 0}>clear</button>
        </div>
        <div className="num-picker">
          {available.map((n) => (
            <button key={n} type="button" className={`num ${picks.includes(n) ? 'on' : ''}`}
              disabled={!picks.includes(n) && picks.length >= 16} onClick={() => toggle(n)}>{n}</button>
          ))}
        </div>
        {error && <div className="banner error-banner">{error}</div>}
        <button type="button" className={`primary wide ${confirming ? 'danger-bg' : ''}`}
          disabled={picks.length !== 16 || busy || !app.live}
          onClick={() => (confirming ? void lock() : setConfirming(true))}>
          {busy ? 'Locking…' : !app.live ? '🔒 Lock in (when the game opens)' : confirming ? 'Tap again: lock in for good' : '🔒 Lock in'}
        </button>
        {confirming && <p className="help">Once locked, your board can't change.</p>}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------
function PlayBoard({ my, app, playerId, onLogForSquare }: { my: MyBingo; app: AppState; playerId: string; onLogForSquare: (p: number) => void }) {
  const board = my.board!;
  const [open, setOpen] = useState<number | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const counted = countedPositions(my.completions);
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
        <h2>🎯 My board</h2>
        <div className="bingo-stats">
          <span><strong>{counted.size}</strong>/16 squares</span>
          <span><strong>{lines.length}</strong> bingo{lines.length === 1 ? '' : 's'}</span>
          {my.standing?.first_bingo_at && <span>1st bingo {clock(my.standing.first_bingo_at)}</span>}
          {my.standing?.blackout_at && <span>⬛ Blackout {clock(my.standing.blackout_at)}</span>}
        </div>
        <BingoGrid numbers={board.numbers} completions={my.completions} challenges={my.challenges} onTap={app.live ? setOpen : undefined} />
        <p className="help">
          {app.live ? 'Tap a square to see it and mark it done. 🥟 squares are completed by logging a dumpling.' : 'Squares unlock when the game is live.'}
        </p>
      </section>

      {open !== null && (
        <SquareSheet
          playerId={playerId}
          position={open}
          challenge={my.challenges.get(board.numbers[open]) ?? { number: board.numbers[open], text: '', active: true, requires_dumpling: false }}
          completion={my.completions.find((c) => c.position === open && !c.retracted) ?? null}
          onClose={() => setOpen(null)}
          onLog={() => { setOpen(null); onLogForSquare(open); }}
          onChanged={async (marked) => {
            const before = lines.length;
            await my.reload().catch(() => {});
            if (marked && !counted.has(open)) {
              const after = completeLines(new Set([...counted, open]));
              if (counted.size + 1 === 16) setCelebrate('⬛⬛ BLACKOUT! ⬛⬛');
              else if (after.length > before) setCelebrate(after.length === 1 ? '🎉 BINGO! 🎉' : `🎉 BINGO #${after.length}! 🎉`);
            }
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function SquareSheet({ playerId, position, challenge, completion, onClose, onLog, onChanged }: {
  playerId: string;
  position: number;
  challenge: Challenge;
  completion: Completion | null;
  onClose: () => void;
  onLog: () => void;
  onChanged: (marked: boolean) => Promise<void>;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmUnmark, setConfirmUnmark] = useState(false);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);
  const geo = usePinDrop();

  const act = async (fn: () => Promise<unknown>, marked: boolean) => {
    setBusy(true);
    setError(null);
    try { await fn(); await onChanged(marked); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  const p = photoUrl(completion?.photo_path);
  const denied = !!completion?.excluded;
  const done = !!completion && !denied;

  const markForm = (
    <>
      <div className="field">
        <span className="field-label">Proof photo <span className="opt">(optional)</span></span>
        <PhotoInput id={`bingo-photo-${position}`} playerId={playerId} value={photo} onChange={setPhoto} />
      </div>
      <div className="field">
        <span className="field-label">Location <span className="opt">(optional)</span></span>
        <button type="button" className="secondary" onClick={() => geo.drop()}>{geo.pin ? '📍 Update location' : '📍 Drop a pin here'}</button>
        {geo.pin && <button type="button" className="link" onClick={geo.clear}>clear</button>}
        {geo.status && <div className="help">{geo.status}</div>}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="bingo-note">Note <span className="opt">(optional)</span></label>
        <textarea id="bingo-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button type="button" className="primary wide" disabled={busy || uploading > 0}
        onClick={() => void act(() => markSquare(position, photo, note, geo.pin), true)}>
        {busy ? 'Saving…' : uploading > 0 ? 'Waiting for photo…' : denied ? 'Resubmit ✓' : 'Mark complete ✓'}
      </button>
    </>
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Challenge ${challenge.number}`}>
        <div className="card-head">
          <span className="help">Challenge #{challenge.number} · row {Math.floor(position / 4) + 1}, col {(position % 4) + 1}</span>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        <p className="challenge-text">{challenge.text}</p>

        {denied && <div className="banner error-banner">✗ The hosts denied this one. {challenge.requires_dumpling ? 'Fix the dumpling entry from the Feed, or log a new dumpling for it.' : 'You can resubmit it below.'}</div>}

        {done && (
          <>
            <div className="banner ok-banner">✓ Done at {clock(completion!.completed_at)}{completion!.dumpling_entry_id ? ' (with a logged dumpling)' : ''}</div>
            {p && <img className="feed-photo" src={p} alt="" />}
            {completion!.note && <p className="help">{completion!.note}</p>}
            <PinLine c={completion!} />
            <button type="button" className={confirmUnmark ? 'primary wide danger-bg' : 'secondary wide'} disabled={busy}
              onClick={() => (confirmUnmark ? void act(() => unmarkSquare(position), false) : setConfirmUnmark(true))}>
              {busy ? '…' : confirmUnmark ? 'Tap again to unmark' : 'Unmark this square'}
            </button>
          </>
        )}

        {!done && (challenge.requires_dumpling ? (
          <>
            <p className="help">🥟 This challenge is completed by logging a dumpling for it.</p>
            <button type="button" className="primary wide" onClick={onLog}>🥟 Log a dumpling for this square</button>
          </>
        ) : markForm)}

        {error && <div className="banner error-banner">{error}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Someone else's board (opened from the Feed tab's bingo leaderboard)
// ---------------------------------------------------------------------
export function BoardViewer({ standing, challenges, onClose }: { standing: Standing; challenges: Map<number, Challenge>; onClose: () => void }) {
  const [completions, setCompletions] = useState<Completion[] | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('bingo_completions').select(COMPLETION_COLS).eq('board_id', standing.board_id);
    if (error) throw new Error(error.message);
    setCompletions(data as Completion[]);
    debugLog('bingo.view_board', { board: standing.board_id, n: data.length });
  }, [standing.board_id]);
  useLiveRefresh(load, `viewboard-${standing.board_id}`, BINGO_TABLES);

  const done = (completions ?? []).filter((c) => !c.retracted && !c.excluded).sort((a, b) => b.completed_at.localeCompare(a.completed_at));
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${standing.nickname}'s board`}>
        <div className="card-head">
          <h2>{standing.nickname}'s board</h2>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        <div className="bingo-stats">
          <span><strong>{standing.completed}</strong>/16</span>
          <span><strong>{standing.bingos}</strong> bingos</span>
          {standing.first_bingo_at && <span>1st bingo {clock(standing.first_bingo_at)}</span>}
          {standing.blackout_at && <span>⬛ {clock(standing.blackout_at)}</span>}
        </div>
        {completions === null ? <p className="help">Loading…</p> :
          <BingoGrid numbers={standing.numbers} completions={completions} challenges={challenges} />}
        {done.length > 0 && (
          <ul className="feed-entries">
            {done.map((c) => {
              const ph = photoUrl(c.photo_path);
              const n = standing.numbers[c.position];
              return (
                <li key={c.id}>
                  {ph ? <a href={ph} target="_blank" rel="noreferrer"><img src={ph} alt="" loading="lazy" /></a> : <div className="no-photo">🎯</div>}
                  <div>
                    <div><strong>#{n}</strong> {challenges.get(n)?.text}</div>
                    <div className="help">{clock(c.completed_at)}{c.note ? ` · ${c.note}` : ''}</div>
                    <PinLine c={c} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** "📍 address" with a map link, for a completion that has a pin. */
export function PinLine({ c }: { c: Pick<Completion, 'lat' | 'lng' | 'location_text'> }) {
  if (c.lat === null || c.lng === null || c.lat === undefined) return null;
  return (
    <div className="help pin-line">
      📍 <a href={mapsLink(c.lat, c.lng!)} target="_blank" rel="noreferrer">{c.location_text || `${c.lat}, ${c.lng}`}</a>
    </div>
  );
}
