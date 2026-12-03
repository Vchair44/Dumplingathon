import { useState } from 'react';
import { DebugPanel } from './components/DebugPanel';
import { DumplingForm } from './components/DumplingForm';
import { debugEnabled, debugLog } from './lib/debug';
import { getInitialNickname, getPlayerId, saveNickname } from './lib/player';
import { configError } from './lib/supabase';

const playerId = getPlayerId(); // stable for the life of this browser (invariant P1)

export default function App() {
  const [nickname, setNickname] = useState(getInitialNickname);
  const [success, setSuccess] = useState<string | null>(null);

  const nickOk = nickname.trim().length >= 1 && nickname.trim().length <= 40;

  return (
    <main>
      <header>
        <h1>🥟 Dumplingathon</h1>
      </header>

      {configError && <div className="banner error-banner">{configError}</div>}

      <section className="card">
        <label htmlFor="nickname" className="field-label">Your nickname <span className="req">*</span></label>
        <input id="nickname" type="text" maxLength={40} value={nickname} placeholder="So the leaderboard knows it's you"
          onChange={(e) => setNickname(e.target.value)}
          onBlur={() => { saveNickname(nickname); debugLog('nickname.saved', nickname.trim()); }} />
        {!nickOk && <div className="help">Enter a nickname to submit.</div>}
      </section>

      {success && (
        <div className="banner ok-banner" role="status">
          ✅ Logged {success}!{' '}
          <button type="button" className="link" onClick={() => setSuccess(null)}>dismiss</button>
        </div>
      )}

      <DumplingForm
        playerId={playerId}
        nickname={nickname}
        disabled={!nickOk || !!configError}
        onSubmitted={(visitId, summary) => {
          saveNickname(nickname); // also persist on submit, in case blur never fired
          setSuccess(summary);
          debugLog('submit.success', { visitId, summary });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {debugEnabled && <DebugPanel playerId={playerId} nickname={nickname} />}
    </main>
  );
}
