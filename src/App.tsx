import { useState } from 'react';
import { Admin } from './components/Admin';
import { Bingo } from './components/Bingo';
import { Board } from './components/Board';
import { DebugPanel } from './components/DebugPanel';
import { DumplingForm } from './components/DumplingForm';
import { debugEnabled, debugLog } from './lib/debug';
import { getInitialNickname, getPlayerId, saveNickname } from './lib/player';
import { useRoute } from './lib/router';
import { configError } from './lib/supabase';

const playerId = getPlayerId(); // stable for the life of this browser (invariant P1)

export default function App() {
  const route = useRoute();
  const [nickname, setNickname] = useState(getInitialNickname);
  const [success, setSuccess] = useState<string | null>(null);

  const nickOk = nickname.trim().length >= 1 && nickname.trim().length <= 40;

  return (
    <main>
      <header className="top">
        <h1>🥟 Dumplingathon</h1>
        <nav className="tabs">
          <a href="#log" className={route === 'log' ? 'on' : ''}>🥟 Log</a>
          <a href="#board" className={route === 'board' ? 'on' : ''}>🏆 Ranks</a>
          <a href="#bingo" className={route === 'bingo' ? 'on' : ''}>🎯 Bingo</a>
          {route === 'admin' && <a href="#admin" className="on">Admin</a>}
        </nav>
      </header>

      {configError && <div className="banner error-banner">{configError}</div>}

      {(route === 'log' || route === 'bingo') && (
        <section className="card">
          <label htmlFor="nickname" className="field-label">Your nickname <span className="req">*</span></label>
          <input id="nickname" type="text" maxLength={40} value={nickname} placeholder="So the leaderboard knows it's you"
            onChange={(e) => setNickname(e.target.value)}
            onBlur={() => { saveNickname(nickname); debugLog('nickname.saved', nickname.trim()); }} />
          {!nickOk && <div className="help">Enter a nickname to play.</div>}
        </section>
      )}

      {/* Log stays mounted (just hidden) so a half-filled form survives a peek at another tab. */}
      <div hidden={route !== 'log'}>

        {success && (
          <div className="banner ok-banner" role="status">
            ✅ Logged {success}! <a href="#board">See the board →</a>{' '}
            <button type="button" className="link" onClick={() => setSuccess(null)}>dismiss</button>
          </div>
        )}

        <DumplingForm
          playerId={playerId}
          nickname={nickname}
          disabled={!nickOk || !!configError}
          onSubmitted={(visitId, summary) => {
            saveNickname(nickname);
            setSuccess(summary);
            debugLog('submit.success', { visitId, summary });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>

      {route === 'board' && <Board playerId={playerId} />}
      {route === 'bingo' && <Bingo playerId={playerId} nickname={nickname} nickOk={nickOk} />}
      {route === 'admin' && <Admin />}

      {debugEnabled && <DebugPanel playerId={playerId} nickname={nickname} />}
    </main>
  );
}
