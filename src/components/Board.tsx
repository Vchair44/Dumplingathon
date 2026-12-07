import { useCallback, useState } from 'react';
import { timeAgo, useLiveRefresh, type LiveStatus } from '../lib/live';
import { photoUrl, supabase } from '../lib/supabase';
import { VISIT_SELECT, type LeaderRow, type VisitRow } from '../lib/types';

const FEED_LIMIT = 30;

/** Competition ranking: ties share a rank (1, 1, 3). */
function ranked<T>(rows: T[], score: (r: T) => number): (T & { rank: number })[] {
  let prev = Number.NaN;
  let rank = 0;
  return rows.map((r, i) => {
    const s = score(r);
    if (s !== prev) { rank = i + 1; prev = s; }
    return { ...r, rank };
  });
}

export function LiveDot({ status }: { status: LiveStatus }) {
  const text = status === 'live' ? 'live' : status === 'connecting' ? 'connecting…' : 'offline, refreshing every 30s';
  return <span className={`live-dot ${status}`}>● {text}</span>;
}

export function Board({ playerId }: { playerId: string }) {
  const [leaders, setLeaders] = useState<LeaderRow[] | null>(null);
  const [feed, setFeed] = useState<VisitRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'total' | 'unique'>('total');

  const load = useCallback(async () => {
    if (!supabase) return;
    const [lb, fd] = await Promise.all([
      supabase.from('leaderboard').select('*'),
      supabase.from('restaurant_visits').select(VISIT_SELECT)
        .eq('excluded', false).order('created_at', { ascending: false }).limit(FEED_LIMIT),
    ]);
    if (lb.error || fd.error) {
      const msg = lb.error?.message ?? fd.error?.message ?? 'unknown error';
      setError(msg);
      throw new Error(msg);
    }
    setError(null);
    setLeaders(lb.data as LeaderRow[]);
    setFeed(fd.data as unknown as VisitRow[]);
  }, []);

  const status = useLiveRefresh(load, 'board');

  const scoreOf = (r: LeaderRow) => (tab === 'total' ? r.total_dumplings : r.unique_dumplings);
  const rows = ranked(
    (leaders ?? []).filter((r) => r.total_dumplings > 0)
      .sort((a, b) => scoreOf(b) - scoreOf(a) || a.nickname.localeCompare(b.nickname)),
    scoreOf,
  );

  return (
    <>
      {error && <div className="banner error-banner">Couldn't load: {error}</div>}

      <section className="card">
        <div className="card-head">
          <h2>🏆 Leaderboard</h2>
          <LiveDot status={status} />
        </div>
        <div className="seg">
          <button type="button" className={tab === 'total' ? 'on' : ''} onClick={() => setTab('total')}>Most eaten</button>
          <button type="button" className={tab === 'unique' ? 'on' : ''} onClick={() => setTab('unique')}>Most unique</button>
        </div>
        {leaders === null ? <p className="help">Loading…</p> : rows.length === 0 ? <p className="help">No dumplings yet. Be the first!</p> : (
          <ol className="leaders">
            {rows.map((r) => (
              <li key={r.player_id} className={r.player_id === playerId ? 'me' : ''}>
                <span className="rank">{r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</span>
                <span className="who">{r.nickname}{r.player_id === playerId && ' (you)'}</span>
                <span className="score">{scoreOf(r)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <h2 className="section-title">Latest</h2>
      {feed === null ? <p className="help">Loading…</p> : feed.length === 0 ? <p className="help">Nothing yet.</p> : (
        feed.map((v) => {
          const entries = v.dumpling_entries.filter((e) => !e.excluded);
          if (entries.length === 0) return null;
          const total = entries.reduce((s, e) => s + e.count, 0);
          const vPhoto = photoUrl(v.photo_path);
          return (
            <article className="card feed-item" key={v.id}>
              <div className="feed-head">
                <strong>{v.nickname}</strong> ate <strong>{total}</strong> at <strong>{v.restaurant_name}</strong>
                <div className="help">{timeAgo(v.created_at)}{v.location_text ? ` · ${v.location_text}` : ''}</div>
              </div>
              {vPhoto && <a href={vPhoto} target="_blank" rel="noreferrer"><img className="feed-photo" src={vPhoto} alt="" loading="lazy" /></a>}
              <ul className="feed-entries">
                {entries.map((e) => {
                  const p = photoUrl(e.photo_path);
                  return (
                    <li key={e.id}>
                      {p ? <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="" loading="lazy" /></a> : <div className="no-photo">🥟</div>}
                      <div>
                        <div><strong>{e.name}</strong> × {e.count}</div>
                        <div className="stars" aria-label={`${e.final_rating} out of 5`}>{'★'.repeat(e.final_rating)}{'☆'.repeat(5 - e.final_rating)}</div>
                        {e.notes && <div className="help">{e.notes}</div>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })
      )}
    </>
  );
}
