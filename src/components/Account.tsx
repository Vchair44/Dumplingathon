import { useState } from 'react';
import { enter, rename, signOut, useSession } from '../lib/session';
import type { Level } from '../lib/totals';

/** Header chip: nickname + stomach-capacity title, and how far to the next title ("level up"). */
export function AccountChip({ onOpen, level }: { onOpen: () => void; level: Level | null }) {
  const s = useSession();
  if (!s) return <button type="button" className="account-chip signed-out" onClick={onOpen}>Sign in</button>;
  return (
    <button type="button" className="account-chip" onClick={onOpen}
      title={level ? `Dumpling XP ${level.xp} · Score ${level.score} · Stomach capacity: ${level.tier.name}` : undefined}>
      <span className="chip-line"><span className="chip-name">👤 {s.nickname}</span>{level && <span className="rank-tier">{level.tier.name}</span>}</span>
      {level && (
        // Progress inside the current title: dumplings since reaching it / dumplings this title spans (ranks.ts L1).
        <span className="chip-progress" aria-label={level.next ? `${level.into} of ${level.span} dumplings to ${level.next.name}` : 'Max level'}>
          <span className="chip-bar"><span style={{ width: `${Math.min(100, (level.into / level.span) * 100)}%` }} /></span>
          <span className="chip-next">{level.next ? `${level.into}/${level.span} to ${level.next.name}` : 'Max level'}</span>
        </span>
      )}
    </button>
  );
}

export function SignInPrompt({ onOpen, what }: { onOpen: () => void; what: string }) {
  return (
    <section className="card">
      <h2>👋 Pick a nickname to {what}</h2>
      <p className="help">Choose a nickname and a 4-digit PIN. Use the same two on any phone or laptop to keep playing as yourself.</p>
      <button type="button" className="primary wide" onClick={onOpen}>Choose nickname</button>
    </section>
  );
}

export function AccountSheet({ onClose }: { onClose: () => void }) {
  const s = useSession();
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Account">
        <div className="card-head">
          <h2>{s ? `👤 ${s.nickname}` : 'Play as…'}</h2>
          <button type="button" className="link" onClick={onClose}>close</button>
        </div>
        {s ? <SignedIn onDone={onClose} /> : <SignInForm onDone={onClose} />}
      </div>
    </div>
  );
}

function SignInForm({ onDone }: { onDone: () => void }) {
  const [nick, setNick] = useState('');
  const [pin, setPin] = useState('');
  const [confirmNew, setConfirmNew] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);

  const go = async (create: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await enter(nick, pin, create);
    setBusy(false);
    if (r.ok) {
      setWelcome(r.status === 'created' ? 'Welcome! Remember your PIN to sign in on other devices.'
        : r.status === 'claimed' ? 'PIN set. This nickname is yours now.' : 'Welcome back!');
      setTimeout(onDone, 1200);
    } else if ('status' in r) setConfirmNew(r.nickname);
    else setErr(r.error);
  };

  if (welcome) return <div className="banner ok-banner">{welcome}</div>;

  if (confirmNew) {
    return (
      <>
        <p>There's no player called <strong>{confirmNew}</strong> yet. Create it with PIN <strong>{pin}</strong>?</p>
        {err && <div className="banner error-banner">{err}</div>}
        <button type="button" className="primary wide" disabled={busy} onClick={() => void go(true)}>{busy ? '…' : `Create "${confirmNew}"`}</button>
        <button type="button" className="link" onClick={() => setConfirmNew(null)}>← that's a typo, go back</button>
      </>
    );
  }

  const valid = nick.trim().length >= 1 && /^\d{4}$/.test(pin);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid) void go(false); }}>
      <div className="field">
        <label className="field-label" htmlFor="acc-nick">Nickname</label>
        <input id="acc-nick" type="text" maxLength={40} autoComplete="username" value={nick} onChange={(e) => setNick(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="acc-pin">4-digit PIN</label>
        <input id="acc-pin" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="current-password"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <div className="help">New here? Make one up. Already playing? Use the same nickname and PIN as before.</div>
      </div>
      {err && <div className="banner error-banner">{err}</div>}
      <button type="submit" className="primary wide" disabled={busy || !valid}>{busy ? '…' : 'Play'}</button>
    </form>
  );
}

function SignedIn({ onDone }: { onDone: () => void }) {
  const s = useSession()!;
  const [nick, setNick] = useState(s.nickname);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setBusy(true);
    const err = await rename(nick);
    setBusy(false);
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Renamed. Your old entries show the new name too.' });
  };

  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor="acc-rename">Change nickname</label>
        <input id="acc-rename" type="text" maxLength={40} value={nick} onChange={(e) => setNick(e.target.value)} />
      </div>
      <button type="button" className="secondary" disabled={busy || !nick.trim() || nick.trim() === s.nickname} onClick={() => void save()}>Save name</button>
      {msg && <div className={`banner ${msg.ok ? 'ok-banner' : 'error-banner'}`}>{msg.text}</div>}
      <p className="help">To play on another device, sign in there with your nickname and PIN. Forgot your PIN? Ask Winni or the hosts to reset it.</p>
      <button type="button" className="link danger" onClick={() => { void signOut(); onDone(); }}>Sign out of this device</button>
    </>
  );
}
