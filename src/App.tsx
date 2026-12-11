import { useState } from 'react';
import { Admin } from './components/Admin';
import { Bingo } from './components/Bingo';
import { Board } from './components/Board';
import { DebugPanel } from './components/DebugPanel';
import { DumplingForm } from './components/DumplingForm';
import { FrozenNotice, Home, RulesCard } from './components/Home';
import { useAppState } from './lib/appState';
import { debugEnabled, debugLog } from './lib/debug';
import { getInitialNickname, getPlayerId, saveNickname } from './lib/player';
import { useRoute } from './lib/router';
import { configError } from './lib/supabase';

const playerId = getPlayerId(); // stable for the life of this browser (invariant P1)

export default function App() {
  const route = useRoute();
  const app = useAppState();
  const [nickname, setNickname] = useState(getInitialNickname);
  const [success, setSuccess] = useState<string | null>(null);

  const nickOk = nickname.trim().length >= 1 && nickname.trim().length <= 40;

  if (route === 'admin') {
    return (
      <main>
        <header className="top">
          <h1>🥟 Admin</h1>
          <a href="/" className="link">← back to site</a>
        </header>
        {configError && <div className="banner error-banner">{configError}</div>}
        <Admin app={app} />
        {debugEnabled && <DebugPanel playerId={playerId} nickname={nickname} />}
      </main>
    );
  }

  return (
    <main>
      <header className="top">
        <h1>🥟 Dumplingathon</h1>
        <nav className="tabs">
          <a href="#home" className={route === 'home' ? 'on' : ''}>🏠 Home</a>
          <a href="#log" className={route === 'log' ? 'on' : ''}>🥟 Log</a>
          <a href="#board" className={route === 'board' ? 'on' : ''}>🏆 Ranks</a>
          <a href="#bingo" className={route === 'bingo' ? 'on' : ''}>🎯 Bingo</a>
        </nav>
      </header>

      {configError && <div className="banner error-banner">{configError}</div>}

      {route === 'home' && <Home app={app} />}

      {(route === 'log' || route === 'bingo') && (
        <section className="card">
          <label htmlFor="nickname" className="field-label">Your nickname <span className="req">*</span></label>
          <input id="nickname" type="text" maxLength={40} value={nickname} placeholder="So the leaderboard knows it's you"
            onChange={(e) => setNickname(e.target.value)}
            onBlur={() => { saveNickname(nickname); debugLog('nickname.saved', nickname.trim()); }} />
          {!nickOk && <div className="help">Enter a nickname to play.</div>}
        </section>
      )}

      {route === 'log' && app.settings && <RulesCard rules={app.settings.dumpling_rules} collapsible />}
      {route === 'log' && !app.live && <FrozenNotice app={app} />}

      {/* Log stays mounted (just hidden) so a half-filled form survives a peek at another tab or a freeze. */}
      <div hidden={route !== 'log' || !app.live}>
        {success && (
          <div className="banner ok-banner" role="status">
            ✅ Logged {success}! <a href="#board">See the board →</a>{' '}
            <button type="button" className="link" onClick={() => setSuccess(null)}>dismiss</button>
          </div>
        )}

        <DumplingForm
          playerId={playerId}
          nickname={nickname}
          disabled={!nickOk || !!configError || !app.live}
          onSubmitted={(visitId, summary) => {
            saveNickname(nickname);
            setSuccess(summary);
            debugLog('submit.success', { visitId, summary });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>

      {route === 'board' && <Board playerId={playerId} />}
      {route === 'bingo' && <Bingo playerId={playerId} nickname={nickname} nickOk={nickOk} app={app} />}

      {debugEnabled && <DebugPanel playerId={playerId} nickname={nickname} />}
    </main>
  );
}
