import { useState } from 'react';
import { debugLog } from '../lib/debug';
import { timeAgo } from '../lib/live';
import {
  addComment, COMMENT_MAX, deleteComment, REACTIONS, toggleReaction,
  type PostComment, type PostReaction, type PostRef, type ReactionKey,
} from '../lib/social';

/**
 * Reactions + comments under one feed post (015).
 * Shows the newest comment; "View all N comments" expands the rest (oldest first).
 * Authors delete their own (tap twice); admins deny / approve any (denied ones only reach admins, crossed out).
 */
export function PostSocial({ post, comments, reactions, playerId, admin, nameOf, onChanged, onDeny, pending }: {
  post: PostRef;
  comments: PostComment[];          // this post's, oldest first
  reactions: PostReaction[];        // this post's active ones
  playerId: string | null;
  admin?: boolean;
  nameOf: (id: string) => string;
  onChanged: () => Promise<void>;
  onDeny: (table: string, id: string, next: boolean) => void;
  pending: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);   // 'send' | reaction key | comment id
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canAct = !!playerId && !admin;

  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try { await fn(); await onChanged(); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(null); }
  };
  const react = (k: ReactionKey) => {
    debugLog('social.react', { ...post, emoji: k });
    void run(k, () => toggleReaction(post, k));
  };
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    debugLog('social.comment', { ...post, len: body.length });
    if (await run('send', () => addComment(post, body))) { setText(''); setOpen(true); }
  };
  const del = (id: string) => {
    if (confirmDel !== id) { setConfirmDel(id); return; }
    debugLog('social.comment.delete', { id });
    setConfirmDel(null);
    void run(id, () => deleteComment(id));
  };

  const shown = open ? comments : comments.slice(-1);
  const hidden = comments.length - shown.length;

  return (
    <div className="social">
      <div className="reactions" role="group" aria-label="Reactions">
        {REACTIONS.map((r) => {
          const n = reactions.filter((x) => x.emoji === r.key).length;
          const mine = !!playerId && reactions.some((x) => x.emoji === r.key && x.player_id === playerId);
          if (!canAct && n === 0) return null;
          return (
            <button key={r.key} type="button" className={`react ${mine ? 'on' : ''}`} disabled={!canAct || busy === r.key}
              aria-pressed={mine} aria-label={`${r.label}${n ? `, ${n}` : ''}`} onClick={() => react(r.key)}>
              <span>{r.emoji}</span>{n > 0 && <span className="react-n">{n}</span>}
            </button>
          );
        })}
      </div>

      {comments.length > 0 && (
        <ul className="comments">
          {hidden > 0 && (
            <li><button type="button" className="link more-comments" onClick={() => { setOpen(true); debugLog('social.comments.expand', post); }}>
              View all {comments.length} comments
            </button></li>
          )}
          {shown.map((c) => (
            <li key={c.id} className={`comment ${c.excluded ? 'denied' : ''}`}>
              <div className="comment-body">
                <strong>{nameOf(c.player_id)}</strong> <span className="comment-text">{c.body}</span>
                <span className="help"> · {timeAgo(c.created_at)}</span>
                {c.excluded && <span className="denied-tag"> ✗ Denied</span>}
              </div>
              {canAct && c.player_id === playerId && (
                <button type="button" className={`link comment-del ${confirmDel === c.id ? 'danger' : ''}`} disabled={busy === c.id} onClick={() => del(c.id)}>
                  {confirmDel === c.id ? 'tap again' : 'delete'}
                </button>
              )}
              {admin && (
                <button type="button" className={`toggle ${c.excluded ? 'off' : 'on'}`} disabled={pending.has(c.id)}
                  onClick={() => onDeny('post_comments', c.id, !c.excluded)}>
                  {pending.has(c.id) ? '…' : c.excluded ? '✓ Approve' : '✗ Deny'}
                </button>
              )}
            </li>
          ))}
          {open && comments.length > 1 && (
            <li><button type="button" className="link more-comments" onClick={() => setOpen(false)}>Show less</button></li>
          )}
        </ul>
      )}

      {canAct && (
        <form className="comment-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input type="text" placeholder="Add a comment…" aria-label="Add a comment" maxLength={COMMENT_MAX} value={text}
            onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="secondary" disabled={!text.trim() || busy === 'send'}>{busy === 'send' ? '…' : 'Post'}</button>
        </form>
      )}
      {error && <div className="banner error-banner">{error}</div>}
    </div>
  );
}
