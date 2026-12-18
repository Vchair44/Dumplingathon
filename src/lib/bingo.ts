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
  position: number | null;          // board square 0..15; null for a bonus challenge (014 X1)
  challenge_number: number | null;  // bonus challenge (after a blackout); null for a board square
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
  extras: number;                 // 014 X3: counted bonus challenges
  extras_last_at: string | null;
}

export interface Challenge { number: number; text: string; active: boolean }

export const COMPLETION_COLS =
  'id, board_id, player_id, position, challenge_number, photo_path, photo_blur, note, retracted, excluded, completed_at, dumpling_entry_id, lat, lng, location_text';

export const BINGO_TABLES = ['bingo_boards', 'bingo_completions', 'bingo_challenges'];

/** Positions that count on the client side (server also checks linked dumplings, board exclusion). */
/** Squares that count: not retracted, not denied (mirrors bingo_counted; 013 A2: the dumpling doesn't matter). */
export function countedPositions(completions: Completion[]): Set<number> {
  return new Set(completions.filter((c) => !c.retracted && !c.excluded && c.position !== null).map((c) => c.position!));
}
/** The challenge number a completion is for: its bonus number, or the number on its board square. */
export const challengeOf = (c: Completion, numbers: number[]) => c.challenge_number ?? numbers[c.position ?? -1];
export type CrownTier = 'silver' | 'gold';
/**
 * Crowns (014): 🥈 silver = a current blackout on a board the hosts haven't denied;
 * 🥇 gold ("Completionist") = that, plus every other ACTIVE challenge completed as a bonus (all 64 when 64 are active).
 * `extras` counts counted bonus rows; one for a challenge deactivated later still counts, which can only make
 * gold easier in that rare case.
 */
export function crownTier(s: Standing | null | undefined, challenges: Map<number, Challenge>): CrownTier | null {
  if (!s || !s.blackout_at || s.excluded) return null;
  const needed = [...challenges.values()].filter((c) => c.active && !s.numbers.includes(c.number)).length;
  return challenges.size > 0 && s.extras >= needed ? 'gold' : 'silver';
}
export const completeLines = (counted: Set<number>) => LINES.filter((l) => l.every((p) => counted.has(p)));

export async function loadChallenges(): Promise<Map<number, Challenge>> {
  if (!supabase) return new Map();
  const { data, error } = await supabase.from('bingo_challenges').select('number, text, active').order('number');
  if (error) throw new Error(error.message);
  return new Map((data as Challenge[]).map((c) => [c.number, c]));
}

/** Player write: sends the session token; the server derives the player. */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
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
/** 012 A1: mark any square; photo, pin, note and a posted dumpling are all optional. */
export const markSquare = (position: number, photoPath: string | null, note: string, pin: Pin | null, blur = false, entryId: string | null = null) =>
  rpc<string>('bingo_mark', {
    p_position: position, p_photo_path: photoPath, p_note: note,
    p_lat: pin?.lat ?? null, p_lng: pin?.lng ?? null, p_location: pin?.address ?? null,
    p_photo_blur: blur && !!photoPath, p_entry_id: entryId,
  });
/** E2: edit a completed square's photo / note / blur (exact values; completion time unchanged). */
export const editSquare = (position: number, photoPath: string | null, note: string, blur: boolean, entryId: string | null) =>
  rpc<string>('bingo_edit_square', { p_position: position, p_photo_path: photoPath, p_note: note, p_photo_blur: blur && !!photoPath, p_entry_id: entryId });
export const unmarkSquare = (position: number) => rpc<null>('bingo_unmark', { p_position: position });
/** 014 X4: bonus challenges (any active challenge not on my board), only while I have a blackout. */
export const markExtra = (number: number, photoPath: string | null, note: string, pin: Pin | null, blur = false, entryId: string | null = null) =>
  rpc<string>('bingo_extra_mark', {
    p_number: number, p_photo_path: photoPath, p_note: note,
    p_lat: pin?.lat ?? null, p_lng: pin?.lng ?? null, p_location: pin?.address ?? null,
    p_photo_blur: blur && !!photoPath, p_entry_id: entryId,
  });
export const editExtra = (number: number, photoPath: string | null, note: string, blur: boolean, entryId: string | null) =>
  rpc<string>('bingo_extra_edit', { p_number: number, p_photo_path: photoPath, p_note: note, p_photo_blur: blur && !!photoPath, p_entry_id: entryId });
export const unmarkExtra = (number: number) => rpc<null>('bingo_extra_unmark', { p_number: number });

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
  myDumplings: MyDumpling[];        // my dumplings that currently count, newest first (optional attachment on squares)
  status: LiveStatus;
  reload: () => Promise<void>;
}

export interface MyDumpling { id: string; name: string; count: number; restaurant: string; at: string; photo_path: string | null; photo_blur: boolean }

export function useMyBingo(playerId: string | null): MyBingo {
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [completions, setCompletions] = useState<Completion[]>([]);
  const [challenges, setChallenges] = useState<Map<number, Challenge>>(new Map());
  const [standing, setStanding] = useState<Standing | null>(null);
  const [myDumplings, setMyDumplings] = useState<MyDumpling[]>([]);

  const load = useCallback(async () => {
    if (!supabase) return;
    const ch = await loadChallenges();
    setChallenges(ch);
    if (!playerId) { setBoard(null); setCompletions([]); setStanding(null); setMyDumplings([]); return; }
    const [b, mv] = await Promise.all([
      supabase.from('bingo_boards').select('*').eq('player_id', playerId).maybeSingle(),
      supabase.from('restaurant_visits')
        .select('restaurant_name, excluded, created_at, dumpling_entries(id, name, count, photo_path, photo_blur, excluded, replaced)')
        .eq('player_id', playerId).order('created_at', { ascending: false }),
    ]);
    if (b.error) throw new Error(b.error.message);
    if (mv.error) throw new Error(mv.error.message);
    // Counted = entry not denied, not replaced, visit not denied (same rule as counted_entries).
    type V = { restaurant_name: string; excluded: boolean; created_at: string; dumpling_entries: { id: string; name: string; count: number; photo_path: string | null; photo_blur: boolean; excluded: boolean; replaced: boolean }[] };
    const mine = (mv.data as V[]).filter((v) => !v.excluded).flatMap((v) => v.dumpling_entries.filter((e) => !e.excluded && !e.replaced)
      .map((e) => ({ id: e.id, name: e.name, count: e.count, restaurant: v.restaurant_name, at: v.created_at, photo_path: e.photo_path, photo_blur: e.photo_blur })));
    setMyDumplings(mine);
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
  return { board, completions, challenges, standing, myDumplings, status, reload: load };
}

