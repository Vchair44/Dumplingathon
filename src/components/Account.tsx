import { useState } from 'react';
import { changePin, enter, PIN_RE, rename, signOut, SIGNIN_PIN_RE, useSession } from '../lib/session';
import type { Level } from '../lib/totals';
import { Crown } from './Crown';
import type { CrownTier } from '../lib/bingo';

/** Header chip: nickname + stomach-capacity title, and how far to the next title ("level up"). */
export function AccountChip({ onOpen, level, crown }: { onOpen: () => void; level: Level | null; crown?: CrownTier | null }) {
  const s = useSession();
  if (!s) return <button type="button" className="account-chip signed-out" onClick={onOpen}>Sign in</button>;
  return (
    <button type="button" className="account-chip" onClick={onOpen}
      title={level ? `${level.xp} dumplings eaten · Score ${level.score} · Stomach capacity: ${level.tier.name}${level.next ? ` · ${level.span - level.into} more to ${level.next.name}` : ''}` : undefined}>
      <span className="chip-line"><span className="chip-name">👤 {s.nickname}</span>{crown && <Crown tier={crown} />}{level && <span className="rank-tier">{level.tier.name}</span>}</span>
      {level && (
        // Line 2: total dumplings eaten, then progress inside the current title, then the fraction
        // (dumplings since reaching it / dumplings this title spans, ranks.ts L1). Next title name is in the tooltip.
        <span className="chip-progress" aria-label={`${level.xp} dumplings eaten. ${level.next ? `${level.into} of ${level.span} to ${level.next.name}` : 'Max level'}`}>
          <span className="chip-total">🥟 {level.xp}</span>
          <span className="chip-bar"><span style={{ width: `${level.next ? Math.min(100, (level.into / level.span) * 100) : 100}%` }} /></span>
          <span className="chip-next">{level.next ? `${level.into}/${level.span}` : 'Max'}</span>
        </span>
      )}
    </button>
  );
}

export function SignInPrompt({ onOpen, what }: { onOpen: () => void; what: string }) {
  return (
    <section className="card">
      <h2>👋 Pick a nickname to {what}</h2>
      <p className="help">Choose a nickname and a PIN of 6 or more digits. Use the same two on any phone or laptop to keep playing as yourself.</p>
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
        {!PIN_RE.test(pin) && <div className="banner error-banner">New PINs need 6–12 digits. Go back and pick a longer one.</div>}
        {err && <div className="banner error-banner">{err}</div>}
        <button type="button" className="primary wide" disabled={busy || !PIN_RE.test(pin)} onClick={() => void go(true)}>{busy ? '…' : `Create "${confirmNew}"`}</button>
        <button type="button" className="link" onClick={() => setConfirmNew(null)}>← that's a typo, go back</button>
      </>
    );
  }

  const valid = nick.trim().length >= 1 && SIGNIN_PIN_RE.test(pin);   // P2: old 4-digit PINs still sign in
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid) void go(false); }}>
      <div className="field">
        <label className="field-label" htmlFor="acc-nick">Nickname</label>
        <input id="acc-nick" type="text" maxLength={40} autoComplete="username" value={nick} onChange={(e) => setNick(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="acc-pin">PIN (6–12 digits)</label>
        <input id="acc-pin" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={12} autoComplete="current-password"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} />
        <div className="help">New here? Make one up. Already playing? Use the same nickname and PIN as before (an old 4-digit PIN still works once; you'll pick a new one).</div>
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
      <ChangePin />
      <p className="help">To play on another device, sign in there with your nickname and PIN. Forgot your PIN? Ask Winni or the hosts to reset it.</p>
      <button type="button" className="link danger" onClick={() => { void signOut(); onDone(); }}>Sign out of this device</button>
    </>
  );
}

/** New PIN + confirm (P1). Used in the account sheet and in the blocking upgrade sheet. */
function PinFields({ onSaved, saveLabel }: { onSaved: () => void; saveLabel: string }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 12);
  const ok = PIN_RE.test(pin) && pin === again;
  const save = async () => {
    setBusy(true); setErr(null);
    const e = await changePin(pin);
    setBusy(false);
    if (e) setErr(e); else { setPin(''); setAgain(''); onSaved(); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) void save(); }}>
      <div className="field">
        <label className="field-label" htmlFor="pin-new">New PIN (6–12 digits)</label>
        <input id="pin-new" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={12} autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value))} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="pin-again">Type it again</label>
        <input id="pin-again" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={12} autoComplete="new-password" value={again} onChange={(e) => setAgain(digits(e.target.value))} />
        {again.length >= 6 && pin !== again && <div className="help">The two PINs don't match yet.</div>}
      </div>
      {err && <div className="banner error-banner">{err}</div>}
      <button type="submit" className="primary wide" disabled={busy || !ok}>{busy ? '…' : saveLabel}</button>
    </form>
  );
}

function ChangePin() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <div className="banner ok-banner">PIN changed. Use the new one on other devices.</div>;
  if (!open) return <button type="button" className="link" onClick={() => setOpen(true)}>Change PIN</button>;
  return <PinFields saveLabel="Save new PIN" onSaved={() => setDone(true)} />;
}

/** C3: blocking sheet while the signed-in player still has a legacy short PIN (server blocks their writes, P4). */
export function PinUpgradeSheet() {
  const s = useSession();
  if (!s?.pinUpgrade) return null;
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-label="Pick a new PIN">
        <h2>🔒 Pick a new PIN</h2>
        <p className="help">PINs are now 6–12 digits. Pick a new one for <strong>{s.nickname}</strong>; use it with your nickname to sign in on other devices.</p>
        <PinFields saveLabel="Save PIN and keep playing" onSaved={() => {}} />
        <button type="button" className="link" onClick={() => void signOut()}>Not you? Sign out</button>
      </div>
    </div>
  );
}
