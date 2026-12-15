// 015: comments and emoji reactions on feed posts (visits and bingo completions).
// The server is the source of truth (RLS hides deleted / denied comments from players and
// inactive reactions from everyone); the client only groups rows by post.

import { rpc } from './bingo';

export interface PostComment {
  id: string;
  player_id: string;
  visit_id: string | null;
  completion_id: string | null;
  body: string;
  excluded: boolean;   // only admins ever receive excluded rows (C3)
  created_at: string;
}
export interface PostReaction { player_id: string; visit_id: string | null; completion_id: string | null; emoji: ReactionKey }

/** Exactly one of the two is set (C1). */
export type PostRef = { visit_id: string; completion_id?: undefined } | { completion_id: string; visit_id?: undefined };
export const postKey = (r: { visit_id?: string | null; completion_id?: string | null }) => (r.visit_id ? `v:${r.visit_id}` : `c:${r.completion_id}`);

export const REACTIONS = [
  { key: 'heart', emoji: '❤️', label: 'Love' },
  { key: 'yum', emoji: '😋', label: 'Yum' },
  { key: 'fire', emoji: '🔥', label: 'Fire' },
  { key: 'dumpling', emoji: '🥟', label: 'Dumpling' },
  { key: 'lol', emoji: '😂', label: 'LOL' },
] as const;
export type ReactionKey = (typeof REACTIONS)[number]['key'];

export const COMMENT_MAX = 300;
export const COMMENT_COLS = 'id, player_id, visit_id, completion_id, body, excluded, created_at';
export const REACTION_COLS = 'player_id, visit_id, completion_id, emoji';
export const SOCIAL_TABLES = ['post_comments', 'post_reactions'];

const target = (p: PostRef) => ({ p_visit_id: p.visit_id ?? null, p_completion_id: p.completion_id ?? null });
export const addComment = (p: PostRef, body: string) => rpc<string>('comment_add', { ...target(p), p_body: body });
export const deleteComment = (id: string) => rpc<null>('comment_delete', { p_comment_id: id });
/** Returns whether my reaction is now on. */
export const toggleReaction = (p: PostRef, emoji: ReactionKey) => rpc<boolean>('react_toggle', { ...target(p), p_emoji: emoji });
