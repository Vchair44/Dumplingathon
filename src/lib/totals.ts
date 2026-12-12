import { useCallback, useState } from 'react';
import { RANK_SCALE_MIN, stomachTier, type Tier } from '../config/ranks';
import { debugLog } from './debug';
import { useLiveRefresh } from './live';
import { supabase } from './supabase';

// Scores come from the `leaderboard` view (migration 010): score = scored dumplings,
// at most 3 per restaurant per player (S1-S4 in 010_scoring.sql). Never computed here.

export interface Scoreboard {
  total: number;                 // T1: sum of every player's score (the header total)
  scores: Map<string, number>;   // player_id -> score
  scale: number;                 // rank/title scale = max(RANK_SCALE_MIN, leader's score)
}

export function useScoreboard(): Scoreboard | null {
  const [board, setBoard] = useState<Scoreboard | null>(null);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('leaderboard').select('player_id, score');
    if (error) throw new Error(error.message);
    const rows = data as { player_id: string; score: number }[];
    const scores = new Map(rows.map((r) => [r.player_id, r.score]));
    const total = rows.reduce((s, r) => s + r.score, 0);
    const scale = Math.max(RANK_SCALE_MIN, ...scores.values());
    debugLog('scores.load', { players: rows.length, total, scale });
    setBoard({ total, scores, scale });
  }, []);
  useLiveRefresh(load, 'scores', ['dumpling_entries', 'restaurant_visits', 'players']);
  return board;
}

export interface Level { score: number; tier: Tier; next: Tier | null; toNext: number }

/** A player's stomach-capacity title and how many more scored dumplings reach the next one. */
export function levelOf(board: Scoreboard | null, playerId: string | null | undefined): Level | null {
  if (!board || !playerId) return null;
  const score = board.scores.get(playerId) ?? 0;
  return { score, ...stomachTier(score, board.scale) };
}
