import { useState } from 'react';
import { AccountChip, AccountSheet, SignInPrompt } from './components/Account';
import { Admin } from './components/Admin';
import { Bingo } from './components/Bingo';
import { DebugPanel } from './components/DebugPanel';
import { DumplingForm } from './components/DumplingForm';
import { Feed } from './components/Feed';
import { FrozenNotice, HeaderCountdown, Home, RulesCard } from './components/Home';
import { useAppState } from './lib/appState';
import { bingoOptions, useMyBingo } from './lib/bingo';
import { debugEnabled, debugLog } from './lib/debug';
import { useRoute } from './lib/router';
import { useSession } from './lib/session';
import { configError, SITE_LABEL } from './lib/supabase';
import { levelOf, useScoreboard } from './lib/totals';

// Header counter verb: picked once per page load (module scope), so it changes on reload
// but never flickers while the total updates live.
const TOTAL_VERBS = ['devoured', 'destroyed', 'demolished', 'decimated', 'defenestrated', 'downed'];
const TOTAL_VERB = TOTAL_VERBS[Math.floor(Math.random() * TOTAL_VERBS.length)];
debugLog('header.verb', { verb: TOTAL_VERB });

export default function App() {
  const route = useRoute();
  const app = useAppState();
  const session = useSession();
  const my = useMyBingo(session?.playerId ?? null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [preselect, setPreselect] = useState<{ position: number; nonce: number } | null>(null);
  const options = bingoOptions(my);
  const scores = useScoreboard();
  const total = scores?.total ?? null;

  if (route === 'admin') {
    return (
      <main>
        <header className="top">
          <h1>🥟 Admin</h1>
          <a href="/" className="link">← back to site</a>
        </header>
        {SITE_LABEL && <div className="site-label">🧪 {SITE_LABEL} SITE: separate test database, not the real game</div>}
        {configError && <div className="banner error-banner">{configError}</div>}
        <Admin app={app} />
        {debugEnabled && <DebugPanel playerId={session?.playerId ?? null} nickname={session?.nickname ?? ''} />}
      </main>
    );
  }

  return (
    <main>
      {SITE_LABEL && <div className="site-label">🧪 {SITE_LABEL} SITE: separate test database, not the real game</div>}
      <header className="top">
        <div className="top-row">
          <AccountChip onOpen={() => setAccountOpen(true)} level={levelOf(scores, session?.playerId)} />
          <HeaderCountdown app={app} />
        </div>
        <div className="title-row">
          <h1>🥟 Winni's Dumplingathon</h1>
          <span className="total-banner" title="Scored dumplings, everyone combined (max 3 per restaurant per player count; XP counts them all)">
            <span className="total-num">{total === null ? '…' : total.toLocaleString()}</span>
            <small>Dumplings {TOTAL_VERB}</small>
          </span>
        </div>
        <nav className="tabs">
          <a href="#home" className={route === 'home' ? 'on' : ''}>🏠 Home</a>
          <a href="#log" className={route === 'log' ? 'on' : ''}>🥟 Post</a>
          <a href="#bingo" className={route === 'bingo' ? 'on' : ''}>🎯 Bingo</a>
          <a href="#board" className={route === 'board' ? 'on' : ''}>🏆 Leaderboard</a>
        </nav>
      </header>

      {configError && <div className="banner error-banner">{configError}</div>}

      {route === 'home' && <Home app={app} />}

      {route === 'log' && (
        <>
          {app.settings && <RulesCard rules={app.settings.dumpling_rules} collapsible />}
          {!app.live && <FrozenNotice app={app} />}
          {app.live && !session && <SignInPrompt onOpen={() => setAccountOpen(true)} what="post dumplings" />}
        </>
      )}

      {/* Log stays mounted (just hidden) so a half-filled form survives a peek at another tab.
          While frozen the form stays visible and fillable; only Submit is greyed out (F4). */}
      {session && (
        <div hidden={route !== 'log'}>
          {success && (
            <div className="banner ok-banner" role="status">
              ✅ Logged {success}! <a href="#board">See the feed →</a>{' '}
              <button type="button" className="link" onClick={() => setSuccess(null)}>dismiss</button>
            </div>
          )}
          <DumplingForm
            key={session.playerId}
            playerId={session.playerId}
            disabled={!!configError || !app.live}
            disabledNote={!app.live ? 'Posting is paused right now. Your entries stay here; submit once the game is open.' : undefined}
            bingo={options}
            preselect={preselect}
            onSubmitted={(visitId, summary) => {
              setSuccess(summary);
              setPreselect(null);
              debugLog('submit.success', { visitId, summary });
              void my.reload().catch(() => {});
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}

      {route === 'bingo' && (session
        ? <Bingo my={my} app={app} playerId={session.playerId}
            onLogForSquare={(position) => { setPreselect({ position, nonce: Date.now() }); window.location.hash = '#log'; }} />
        : <SignInPrompt onOpen={() => setAccountOpen(true)} what="play bingo" />)}

      {route === 'board' && (
        <Feed playerId={session?.playerId ?? null} myCompletions={my.completions} bingoOptions={options} onEdited={() => void my.reload().catch(() => {})} />
      )}

      {accountOpen && <AccountSheet onClose={() => setAccountOpen(false)} />}
      {debugEnabled && <DebugPanel playerId={session?.playerId ?? null} nickname={session?.nickname ?? ''} />}
    </main>
  );
}
