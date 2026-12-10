// Bingo client helpers.
//
// LINES must stay identical to the bingo_lines view in 003_bingo.sql. The
// server is the source of truth for counts/times (bingo_standings); the
// client copy is only used for highlighting and the "BINGO!" celebration.

import { debugLog } from './debug';
import { supabase } from './supabase';

export const SIZE = 4;
export const LINES: number[][] = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // rows
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // columns
  [0, 5, 10, 15], [3, 6, 9, 12],                                // diagonals
];

export interface Board {
  id: string;
  player_id: string;
  numbers: number[];
  excluded: boolean;
  created_at: string;
}

export interface Completion {
  id: string;
  board_id: string;
  player_id: string;
  position: number;
  photo_path: string | null;
  note: string | null;
  retracted: boolean;
  excluded: boolean;
  completed_at: string;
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

export const COMPLETION_COLS = 'id, board_id, player_id, position, photo_path, note, retracted, excluded, completed_at';

/** Positions that count (mirrors bingo_counted, minus the board-excluded check). */
export function countedPositions(completions: Completion[]): Set<number> {
  return new Set(completions.filter((c) => !c.retracted && !c.excluded).map((c) => c.position));
}

export function completeLines(counted: Set<number>): number[][] {
  return LINES.filter((l) => l.every((p) => counted.has(p)));
}

export async function loadChallenges(): Promise<Map<number, string>> {
  if (!supabase) return new Map();
  const { data, error } = await supabase.from('bingo_challenges').select('number, text');
  if (error) throw new Error(error.message);
  return new Map((data as { number: number; text: string }[]).map((c) => [c.number, c.text]));
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase not configured');
  debugLog(`rpc.${fn}.request`, args);
  const t0 = performance.now();
  const { data, error } = await supabase.rpc(fn, args);
  const ms = Math.round(performance.now() - t0);
  if (error) {
    debugLog(`rpc.${fn}.error`, { ms, ...error });
    throw new Error(error.message);
  }
  debugLog(`rpc.${fn}.ok`, { ms, data });
  return data as T;
}

export const createBoard = (playerId: string, nickname: string) =>
  rpc<unknown>('bingo_get_or_create_board', { p_player_id: playerId, p_nickname: nickname.trim() });

export const markSquare = (playerId: string, position: number, photoPath: string | null, note: string) =>
  rpc<string>('bingo_mark', { p_player_id: playerId, p_position: position, p_photo_path: photoPath, p_note: note });

export const unmarkSquare = (playerId: string, position: number) =>
  rpc<null>('bingo_unmark', { p_player_id: playerId, p_position: position });

export function clock(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
}
