// Player identity without accounts.
//
// Invariants:
//   P1. A browser gets exactly one player_id, created on first visit and kept
//       in localStorage. Changing the nickname never changes the id, so
//       leaderboard totals follow the person, not the name.
//   P2. If localStorage is unavailable (some private-browsing modes), we fall
//       back to memory and flag it so the debug panel shows it. The player
//       still works; they'll just get a new id after a reload.
//   P3. ?name=Foo in the URL pre-fills the nickname (like Tally's @ param),
//       but only if no nickname has been saved yet.

import { debugLog } from './debug';

const ID_KEY = 'dumplingathon.playerId';
const NICK_KEY = 'dumplingathon.nickname';

const memory = new Map<string, string>();
export let storageIsPersistent = true;

function get(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    storageIsPersistent = false;
    return memory.get(key) ?? null;
  }
}

function set(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    storageIsPersistent = false;
    memory.set(key, value);
  }
}

/** crypto.randomUUID only exists on https/localhost; phones testing over LAN http need the fallback. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function getPlayerId(): string {
  let id = get(ID_KEY);
  if (!id) {
    id = uuid();
    set(ID_KEY, id);
    debugLog('player.created', { id, persistent: storageIsPersistent });
  }
  return id;
}

export function getInitialNickname(): string {
  const saved = get(NICK_KEY);
  if (saved) return saved;
  const fromUrl = new URLSearchParams(window.location.search).get('name');
  return fromUrl?.trim().slice(0, 40) ?? '';
}

export function saveNickname(nick: string): void {
  set(NICK_KEY, nick.trim());
}
