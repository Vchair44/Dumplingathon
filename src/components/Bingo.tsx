import { useCallback, useState, useSyncExternalStore } from 'react';
import type { AppState } from '../lib/appState';
import {
  BINGO_TABLES, COMPLETION_COLS, challengeOf, clock, completeLines, countedPositions, crownTier, editExtra, editSquare, lockBoard,
  markExtra, markSquare, unmarkExtra, unmarkSquare,
  type Challenge, type Completion, type MyBingo, type MyDumpling, type Standing,
} from '../lib/bingo';
import { debugLog } from '../lib/debug';
import { mapsLink, usePinDrop } from '../lib/geo';
import { useLiveRefresh } from '../lib/live';
import { getUploadsInFlight, subscribeUploads } from '../lib/photos';
import { supabase } from '../lib/supabase';
import { Photo } from './Photo';
import { FrozenNotice } from './Home';
import { PhotoInput } from './PhotoInput';
import { Md } from './Md';
import { CrownFor } from './Crown';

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
  const byPos = new Map(completions.filter((c) => c.position !== null).map((c) => [c.position!, c]));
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
            <span className="sq-num">#{n}</span>
            {!hidden && <span className="sq-text"><Md text={ch?.text ?? '…'} inline /></span>}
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
export function Bingo({ my, app, playerId }: {
  my: MyBingo;
  app: AppState;
  playerId: string;
}) {
  if (my.board === undefined) return <p className="help">Loading…</p>;
  if (my.board === null) return <BoardSetup my={my} app={app} />;
  return <PlayBoard my={my} app={app} playerId={playerId} />;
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
  // Random keeps your picks and fills the empty spots; if all 16 are chosen it re-rolls a fresh 16. Never disabled.
  const random = () => {
    const base = picks.length >= 16 ? [] : picks;
    const next = [...base, ...shuffled(available.filter((n) => !base.includes(n))).slice(0, 16 - base.length)];
    debugLog('bingo.setup.random', { kept: base.length, reroll: picks.length >= 16 });
    set(next);
  };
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
        <p className="help">Pick 16 of the {available.length} numbers (tap to select), or hit Random to fill the rest. Challenges stay secret until you lock in.</p>
        <BingoGrid numbers={preview} completions={[]} challenges={my.challenges} hidden />
        <p className="pick-count"><strong>{picks.length}</strong>/16 picked</p>
        <div className="setup-btns">
          <button type="button" className="secondary" onClick={() => set(shuffled(picks))} disabled={picks.length < 2}>🔀 Shuffle</button>
          <button type="button" className="secondary" onClick={random}>🎲 Random</button>
          <button type="button" className="secondary" onClick={() => set([])} disabled={picks.length === 0}>✖ Clear</button>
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
/** What a sheet is about: a square on my board, or (after a blackout) a bonus challenge (014). */
type Target = { kind: 'square'; position: number } | { kind: 'extra'; number: number };

function PlayBoard({ my, app, playerId }: { my: MyBingo; app: AppState; playerId: string }) {
  const board = my.board!;
  const [open, setOpen] = useState<Target | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const counted = countedPositions(my.completions);
  const lines = completeLines(counted);
  // 014 X4: bonus challenges unlock with a blackout; losing it keeps the ones done but locks new ones.
  const blackout = counted.size === 16 && !board.excluded;
  const extras = my.completions.filter((c) => c.challenge_number !== null && !c.retracted);
  const extrasDone = extras.filter((c) => !c.excluded).length;

  const live = (c: Completion) => !c.retracted;
  const openChallenge = open ? (open.kind === 'square' ? board.numbers[open.position] : open.number) : null;
  const openCompletion = open
    ? my.completions.find((c) => live(c) && (open.kind === 'square' ? c.position === open.position : c.challenge_number === open.number)) ?? null
    : null;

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
        <h2>🎯 My board <CrownFor tier={crownTier(my.standing, my.challenges)} /></h2>
        <div className="bingo-stats">
          <span><strong>{counted.size}</strong>/16 squares</span>
          <span><strong>{lines.length}</strong> bingo{lines.length === 1 ? '' : 's'}</span>
          {my.standing?.first_bingo_at && <span>1st bingo {clock(my.standing.first_bingo_at)}</span>}
          {my.standing?.blackout_at && <span>⬛ Blackout {clock(my.standing.blackout_at)}</span>}
          {extrasDone > 0 && <span><strong>+{extrasDone}</strong> bonus</span>}
        </div>
        <BingoGrid numbers={board.numbers} completions={my.completions} challenges={my.challenges}
          onTap={app.live ? (position) => setOpen({ kind: 'square', position }) : undefined} />
        <p className="help">
          {app.live ? 'Tap a square to see it and mark it done. Add a photo, one of your posted dumplings, or a note if you like.' : 'Squares unlock when the game is live.'}
        </p>
      </section>

      {(blackout || extras.length > 0) && (
        <BonusList board={board.numbers} challenges={my.challenges} extras={extras} unlocked={blackout}
          onOpen={app.live ? setOpen : undefined} />
      )}

      {open !== null && openChallenge !== null && (
        <SquareSheet
          playerId={playerId}
          target={open}
          locked={open.kind === 'extra' && !blackout}
          challenge={my.challenges.get(openChallenge) ?? { number: openChallenge, text: '', active: true }}
          completion={openCompletion}
          onClose={() => setOpen(null)}
          myDumplings={my.myDumplings}
          onChanged={async (marked) => {
            const before = lines.length;
            await my.reload().catch(() => {});
            if (marked && open.kind === 'square' && !counted.has(open.position)) {
              const after = completeLines(new Set([...counted, open.position]));
              if (counted.size + 1 === 16) setCelebrate('⬛⬛ BLACKOUT! ⬛⬛ Silver crown earned. Finish every challenge below for gold.');
              else if (after.length > before) setCelebrate(after.length === 1 ? '🎉 BINGO! 🎉' : `🎉 BINGO #${after.length}! 🎉`);
            }
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

/** 014: after a blackout, every active challenge in number order; the ones not on my board can be completed. */
function BonusList({ board, challenges, extras, unlocked, onOpen }: {
  board: number[]; challenges: Map<number, Challenge>; extras: Completion[]; unlocked: boolean;
  onOpen?: (t: Target) => void;
}) {
  const byNumber = new Map(extras.map((c) => [c.challenge_number!, c]));
  const list = [...challenges.values()].filter((c) => c.active || byNumber.has(c.number)).sort((a, b) => a.number - b.number);
  return (
    <section className="card bonus-card">
      <h2>👑 All challenges</h2>
      <p className="help">{unlocked
        ? 'Blackout! Every challenge is open. Complete the ones that weren\'t on your board for bonus points (they break bingo ties).'
        : 'Bonus challenges are locked until your blackout is back. The ones you did still count.'}</p>
      <ol className="bonus-list">
        {list.map((ch) => {
          const pos = board.indexOf(ch.number);
          const c = byNumber.get(ch.number);
          const state = pos >= 0 ? 'board' : c ? (c.excluded ? 'rejected' : 'done') : 'open';
          const tappable = onOpen && (pos >= 0 || c || unlocked);
          return (
            <li key={ch.number}>
              <button type="button" className={`bonus-row ${state}`} disabled={!tappable}
                onClick={() => onOpen?.(pos >= 0 ? { kind: 'square', position: pos } : { kind: 'extra', number: ch.number })}>
                <span className="bonus-num">#{ch.number}</span>
                <span className="bonus-text"><Md text={ch.text} inline /></span>
                <span className="bonus-mark">{state === 'board' ? '⬛' : state === 'done' ? (c?.photo_path ? '📷' : '✓') : state === 'rejected' ? '✗' : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function SquareSheet({ playerId, target, locked, challenge, completion, myDumplings, onClose, onChanged }: {
  playerId: string;
  target: Target;
  locked: boolean;                   // bonus challenge without a current blackout: view / unmark only
  challenge: Challenge;
  completion: Completion | null;
  myDumplings: MyDumpling[];
  onClose: () => void;
  onChanged: (marked: boolean) => Promise<void>;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [blur, setBlur] = useState(false);
  const [note, setNote] = useState('');
  const [entry, setEntry] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmUnmark, setConfirmUnmark] = useState(false);
  const [editing, setEditing] = useState(false);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);
  const geo = usePinDrop();
  const key = target.kind === 'square' ? `${target.position}` : `x${target.number}`;

  const act = async (fn: () => Promise<unknown>, marked: boolean) => {
    setBusy(true);
    setError(null);
    try { await fn(); await onChanged(marked); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const mark = () => {
    debugLog(target.kind === 'square' ? 'bingo.mark' : 'bingo.extra.mark', { ...target, photo: !!photo, pin: !!geo.pin, entry, noteLen: note.length });
    void act(() => (target.kind === 'square'
      ? markSquare(target.position, photo, note, geo.pin, blur, entry)
      : markExtra(target.number, photo, note, geo.pin, blur, entry)), true);
  };
  const unmark = () => {
    debugLog(target.kind === 'square' ? 'bingo.unmark' : 'bingo.extra.unmark', target);
    void act(() => (target.kind === 'square' ? unmarkSquare(target.position) : unmarkExtra(target.number)), false);
  };

  const denied = !!completion?.excluded;
  const done = !!completion && !denied;
  const linked = completion?.dumpling_entry_id ? myDumplings.find((d) => d.id === completion.dumpling_entry_id) : undefined;

  const markForm = (
    <>
      <div className="field">
        <span className="field-label">Proof photo <span className="opt">(optional)</span></span>
        <PhotoInput id={`bingo-photo-${key}`} playerId={playerId} value={photo} onChange={setPhoto} blur={blur} onBlurChange={setBlur} />
      </div>
      <div className="field">
        <span className="field-label">Location <span className="opt">(optional)</span></span>
        <button type="button" className="secondary" onClick={() => geo.drop()}>{geo.pin ? '📍 Update location' : '📍 Drop a pin here'}</button>
        {geo.pin && <button type="button" className="link" onClick={geo.clear}>clear</button>}
        {geo.status && <div className="help">{geo.status}</div>}
      </div>
      <DumplingSelect id={`bingo-dumpling-${key}`} dumplings={myDumplings} value={entry} onChange={setEntry} />
      <div className="field">
        <label className="field-label" htmlFor="bingo-note">Note <span className="opt">(optional)</span></label>
        <textarea id="bingo-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button type="button" className="primary wide" disabled={busy || uploading > 0} onClick={mark}>
        {busy ? 'Saving…' : uploading > 0 ? 'Waiting for photo…' : denied ? 'Resubmit ✓' : 'Mark complete ✓'}
      </button>
    </>
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Challenge ${challenge.number}`}>
        <div className="card-head">
          <span className="help">{target.kind === 'square'
            ? `Challenge #${challenge.number} · row ${Math.floor(target.position / 4) + 1}, col ${(target.position % 4) + 1}`
            : `👑 Bonus challenge #${challenge.number}`}</span>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        <Md text={challenge.text} className="challenge-text" />

        {denied && <div className="banner error-banner">✗ The hosts denied this one.{locked ? '' : ' You can resubmit it below.'}</div>}
        {locked && <p className="help">Bonus challenges are locked until your blackout is back.</p>}

        {done && (
          <>
            <div className="banner ok-banner">✓ Done at {clock(completion!.completed_at)}{linked ? <> with 🥟 {linked.name} at {linked.restaurant}</> : ''}</div>
            {editing ? (
              <SquareEditForm playerId={playerId} completion={completion!} dumplings={myDumplings} onCancel={() => setEditing(false)}
                onSaved={async () => { setEditing(false); await onChanged(true); }} />
            ) : (
              <>
                {completion!.photo_path && <Photo path={completion!.photo_path} className="feed-photo" blur={completion!.photo_blur} />}
                {completion!.note && <p className="help">{completion!.note}</p>}
                <PinLine c={completion!} />
                {!locked && <button type="button" className="secondary wide" onClick={() => setEditing(true)}>✏️ Edit</button>}
              </>
            )}
            <button type="button" className={confirmUnmark ? 'primary wide danger-bg' : 'secondary wide'} disabled={busy}
              onClick={() => (confirmUnmark ? unmark() : setConfirmUnmark(true))}>
              {busy ? '…' : confirmUnmark ? 'Tap again to unmark' : target.kind === 'square' ? 'Unmark this square' : 'Unmark this challenge'}
            </button>
          </>
        )}

        {!done && !locked && markForm}

        {error && <div className="banner error-banner">{error}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// 013 A1: optionally attach one of my posted dumplings (that still count) to a square.
// The same dumpling may be attached to several squares.
// ---------------------------------------------------------------------
function DumplingSelect({ id, dumplings, value, onChange, keep }: {
  id: string;
  dumplings: MyDumpling[];
  value: string | null;
  onChange: (entryId: string | null) => void;
  keep?: { id: string; label: string }; // edit: the square's current dumpling, even if it no longer counts
}) {
  const extra = keep && !dumplings.some((d) => d.id === keep.id) ? [keep] : [];
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>🥟 One of your posted dumplings <span className="opt">(optional)</span></label>
      {dumplings.length === 0 && extra.length === 0 ? (
        <p className="help">You haven't posted a dumpling yet. <a href="#log">Post one</a> to attach it here.</p>
      ) : (
        <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">None</option>
          {extra.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          {dumplings.map((d) => <option key={d.id} value={d.id}>{d.name} × {d.count} · {d.restaurant}</option>)}
        </select>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// E2: edit a completed square's photo / blur / note (Bingo sheet + Feed).
// Squares completed by a dumpling post are edited through that post instead.
// ---------------------------------------------------------------------
export function SquareEditForm({ playerId, completion, dumplings, onSaved, onCancel }: {
  playerId: string;
  completion: Completion;
  dumplings?: MyDumpling[];          // Bingo tab: can change/clear the dumpling. Feed: omitted, dumpling kept as is.
  onSaved: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(completion.photo_path);
  const [entry, setEntry] = useState<string | null>(completion.dumpling_entry_id);
  const [blur, setBlur] = useState(completion.photo_blur);
  const [note, setNote] = useState(completion.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);

  const save = async () => {
    setBusy(true);
    setError(null);
    debugLog('bingo.edit_square', { position: completion.position, extra: completion.challenge_number, photo: !!photo, blur, noteLen: note.length, entry });
    try {
      await (completion.challenge_number !== null
        ? editExtra(completion.challenge_number, photo, note, blur, entry)
        : editSquare(completion.position!, photo, note, blur, entry));
      await onSaved();
    }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="square-edit">
      <div className="field">
        <span className="field-label">Proof photo <span className="opt">(optional)</span></span>
        <PhotoInput id={`bingo-edit-photo-${completion.id}`} playerId={playerId} value={photo} onChange={setPhoto}
          blur={blur} onBlurChange={setBlur} />
      </div>
      {dumplings && (
        <DumplingSelect id={`bingo-edit-dumpling-${completion.id}`} dumplings={dumplings} value={entry} onChange={setEntry}
          keep={completion.dumpling_entry_id ? { id: completion.dumpling_entry_id, label: 'Current dumpling (no longer counts)' } : undefined} />
      )}
      <div className="field">
        <label className="field-label" htmlFor={`bingo-edit-note-${completion.id}`}>Note <span className="opt">(optional)</span></label>
        <textarea id={`bingo-edit-note-${completion.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <div className="banner error-banner">{error}</div>}
      <button type="button" className="primary wide" disabled={busy || uploading > 0} onClick={() => void save()}>
        {busy ? 'Saving…' : uploading > 0 ? 'Waiting for photo…' : 'Save changes'}
      </button>
      <button type="button" className="link" onClick={onCancel}>cancel</button>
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
          <h2>{standing.nickname}'s board <CrownFor tier={crownTier(standing, challenges)} /></h2>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        <div className="bingo-stats">
          <span><strong>{standing.completed}</strong>/16</span>
          <span><strong>{standing.bingos}</strong> bingos</span>
          {standing.first_bingo_at && <span>1st bingo {clock(standing.first_bingo_at)}</span>}
          {standing.blackout_at && <span>⬛ {clock(standing.blackout_at)}</span>}
          {standing.extras > 0 && <span><strong>+{standing.extras}</strong> bonus</span>}
        </div>
        {completions === null ? <p className="help">Loading…</p> :
          <BingoGrid numbers={standing.numbers} completions={completions} challenges={challenges} />}
        {done.length > 0 && (
          <ul className="feed-entries">
            {done.map((c) => {
              const n = challengeOf(c, standing.numbers);
              return (
                <li key={c.id}>
                  {c.photo_path ? <Photo path={c.photo_path} blur={c.photo_blur} /> : <div className="no-photo">{c.challenge_number !== null ? '👑' : '🎯'}</div>}
                  <div>
                    <div>{c.challenge_number !== null && <span className="bonus-tag">bonus</span>} <strong>#{n}</strong> <Md text={challenges.get(n)?.text ?? ''} inline /></div>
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
