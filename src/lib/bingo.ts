// Bingo client helpers.
//
// LINES must stay identical to the bingo_lines view (003_bingo.sql). The
// server is the source of truth for counts/times (bingo_standings); the
// client copy is only used for highlighting and the "BINGO!" banner.

import { useCallback, useState } from 'react';
import { debugLog } from './debug';
import { useLiveRefresh, type LiveStatus } from './live';
import { getSession, handleAuthError } from './session';
import type { Pin } from './geo';
import { supabase } from './supabase';

export const LINES: number[][] = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // rows
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // columns
  [0, 5, 10, 15], [3, 6, 9, 12],                                // diagonals
];

export interface Board { id: string; player_id: string; numbers: number[]; excluded: boolean; created_at: string }

export interface Completion {
  id: string;
  board_id: string;
  player_id: string;
  position: number;
  photo_path: string | null;
  photo_blur: boolean;
  note: string | null;
  retracted: boolean;
  excluded: boolean;
  completed_at: string;
  dumpling_entry_id: string | null;
  lat: number | null;
  lng: number | null;
  location_text: string | null;
}

export interface Standing {
  board_id: string;
  player_id: string;
  nickname: string;
  numbers: number[];
  excluded: boolean;
  completed: number;
  bingos: number;
  first_bingo_at: string | null;
  blackout_at: string | null;
  last_at: string | null;
}

export interface Challenge { number: number; text: string; active: boolean; requires_dumpling: boolean }

export const COMPLETION_COLS =
  'id, board_id, player_id, position, photo_path, photo_blur, note, retracted, excluded, completed_at, dumpling_entry_id, lat, lng, location_text';

export const BINGO_TABLES = ['bingo_boards', 'bingo_completions', 'bingo_challenges'];

/** Positions that count on the client side (server also checks linked dumplings, board exclusion). */
export function countedPositions(completions: Completion[]): Set<number> {
  return new Set(completions.filter((c) => !c.retracted && !c.excluded).map((c) => c.position));
}
export const completeLines = (counted: Set<number>) => LINES.filter((l) => l.every((p) => counted.has(p)));

export async function loadChallenges(): Promise<Map<number, Challenge>> {
  if (!supabase) return new Map();
  const { data, error } = await supabase.from('bingo_challenges').select('number, text, active, requires_dumpling').order('number');
  if (error) throw new Error(error.message);
  return new Map((data as Challenge[]).map((c) => [c.number, c]));
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase not configured');
  const s = getSession();
  if (!s) throw new Error('Sign in first.');
  debugLog(`rpc.${fn}.request`, args);
  const t0 = performance.now();
  const { data, error } = await supabase.rpc(fn, { p_token: s.token, ...args });
  const ms = Math.round(performance.now() - t0);
  if (error) {
    debugLog(`rpc.${fn}.error`, { ms, ...error });
    handleAuthError(error.message);
    throw new Error(error.message);
  }
  debugLog(`rpc.${fn}.ok`, { ms, data });
  return data as T;
}

export const lockBoard = (numbers: number[]) => rpc<unknown>('bingo_lock_board', { p_numbers: numbers });
export const markSquare = (position: number, photoPath: string | null, note: string, pin: Pin | null, blur = false) =>
  rpc<string>('bingo_mark', {
    p_position: position, p_photo_path: photoPath, p_note: note,
    p_lat: pin?.lat ?? null, p_lng: pin?.lng ?? null, p_location: pin?.address ?? null,
    p_photo_blur: blur && !!photoPath,
  });
/** E2: edit a completed square's photo / note / blur (exact values; completion time unchanged). */
export const editSquare = (position: number, photoPath: string | null, note: string, blur: boolean) =>
  rpc<string>('bingo_edit_square', { p_position: position, p_photo_path: photoPath, p_note: note, p_photo_blur: blur && !!photoPath });
export const unmarkSquare = (position: number) => rpc<null>('bingo_unmark', { p_position: position });

export function clock(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
}

// ---------------------------------------------------------------------
// The signed-in player's own bingo state (shared by the Bingo and Log tabs).
// ---------------------------------------------------------------------
export interface MyBingo {
  board: Board | null | undefined; // undefined = loading
  completions: Completion[];
  challenges: Map<number, Challenge>;
  standing: Standing | null;
  status: LiveStatus;
  reload: () => Promise<void>;
}

export function useMyBingo(playerId: string | null): MyBingo {
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [challenges, setChallenges] = useState<Map<number, Challenge>>(new Map());
  const [standing, setStanding] = useState<Standing | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const ch = await loadChallenges();
    setChallenges(ch);
    if (!playerId) { setBoard(null); setCompletions([]); setStanding(null); return; }
    const b = await supabase.from('bingo_boards').select('*').eq('player_id', playerId).maybeSingle();
    if (b.error) throw new Error(b.error.message);
    const brd = b.data as Board | null;
    setBoard(brd);
    if (!brd) { setCompletions([]); setStanding(null); return; }
    const [c, s] = await Promise.all([
      supabase.from('bingo_completions').select(COMPLETION_COLS).eq('board_id', brd.id),
      supabase.from('bingo_standings').select('*').eq('board_id', brd.id).maybeSingle(),
    ]);
    if (c.error || s.error) throw new Error(c.error?.message ?? s.error?.message);
    setCompletions(c.data as Completion[]);
    setStanding(s.data as Standing | null);
  }, [playerId]);

  const status = useLiveRefresh(load, `mybingo-${playerId ?? 'anon'}`, [...BINGO_TABLES, 'dumpling_entries', 'restaurant_visits']);
  return { board, completions, challenges, standing, status, reload: load };
}

export interface BingoOption { position: number; number: number; text: string; done: boolean; requires: boolean }

/** Squares a dumpling entry can be attached to (Log form). */
export function bingoOptions(my: MyBingo): BingoOption[] {
  if (!my.board) return [];
  const done = countedPositions(my.completions);
  return my.board.numbers.map((n, position) => ({
    position, number: n, text: my.challenges.get(n)?.text ?? `#${n}`, done: done.has(position),
    requires: my.challenges.get(n)?.requires_dumpling ?? false,
  }));
}
