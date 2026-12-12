import { useCallback, useState } from 'react';
import { RANK_SCALE_MIN, stomachTier, type Tier } from '../config/ranks';
import { debugLog } from './debug';
import { useLiveRefresh } from './live';
import { supabase } from './supabase';

// Both numbers come from the `leaderboard` view, never computed here:
//   score = SCORED dumplings, at most 3 per restaurant per player (S1-S4 in 010_scoring.sql).
//           Ranks the leaderboard and sums to the header total ("Dumplings destroyed").
//   xp    = total_dumplings: every counted dumpling eaten, no cap (X1). Drives the
//           stomach-capacity title, rank bar and "level up". Denied/replaced rows count in neither.

export interface Scoreboard {
  total: number;                 // T1: sum of every player's SCORE (the header total)
  scores: Map<string, number>;   // player_id -> score
  xp: Map<string, number>;       // player_id -> dumpling XP (total eaten)
  scale: number;                 // X2: title scale = max(RANK_SCALE_MIN, top player's XP)
}

export function useScoreboard(): Scoreboard | null {
  const [board, setBoard] = useState<Scoreboard | null>(null);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('leaderboard').select('player_id, score, total_dumplings');
    if (error) throw new Error(error.message);
    const rows = data as { player_id: string; score: number; total_dumplings: number }[];
    const scores = new Map(rows.map((r) => [r.player_id, r.score]));
    const xp = new Map(rows.map((r) => [r.player_id, r.total_dumplings]));
    const total = rows.reduce((s, r) => s + r.score, 0);
    const scale = Math.max(RANK_SCALE_MIN, ...xp.values());
    debugLog('scores.load', { players: rows.length, total, totalXp: rows.reduce((s, r) => s + r.total_dumplings, 0), scale });
    setBoard({ total, scores, xp, scale });
  }, []);
  useLiveRefresh(load, 'scores', ['dumpling_entries', 'restaurant_visits', 'players']);
  return board;
}

export interface Level { xp: number; score: number; tier: Tier; next: Tier | null; toNext: number; into: number; span: number }

/** A player's stomach-capacity title (from XP = dumplings eaten) and how many more dumplings reach the next one. */
export function levelOf(board: Scoreboard | null, playerId: string | null | undefined): Level | null {
  if (!board || !playerId) return null;
  const xp = board.xp.get(playerId) ?? 0;
  return { xp, score: board.scores.get(playerId) ?? 0, ...stomachTier(xp, board.scale) };
}
