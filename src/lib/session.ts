// Player accounts: nickname + PIN (migration 005, A1–A5; 012: PINs are 6–12 digits, P1–P5).
//
//   C1. The browser keeps only a random session token + the player's id and
//       nickname (localStorage). No device information is collected.
//   C2. Every write sends the token; the server derives the player from it.
//       If the server says the token is unknown ("Please sign in again."),
//       the session is cleared so the UI prompts for nickname + PIN.
//   C3. (012) session.pinUpgrade = this player still has a legacy short PIN. Set from sign-in,
//       re-checked on load (player_pin_status), and set again if any write fails with the P4
//       message. While true, App shows a blocking "pick a new PIN" sheet.

import { useSyncExternalStore } from 'react';
import { debugLog } from './debug';
import { supabase } from './supabase';

export interface Session {
  token: string;
  playerId: string;
  nickname: string;
  pinUpgrade?: boolean;
}

export const PIN_RE = /^\d{6,12}$/;           // P1: any PIN that is set
export const SIGNIN_PIN_RE = /^\d{4,12}$/;    // P2: old 4-digit PINs still sign in

const KEY = 'dumplingathon.session';
let current: Session | null = read();
const listeners = new Set<() => void>();

function read(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.token && s.playerId ? s : null;
  } catch {
    return null;
  }
}

function write(s: Session | null) {
  current = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch { /* private mode: session lasts for this tab only */ }
  listeners.forEach((l) => l());
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => current,
  );
}
export const getSession = () => current;

export type EnterResult =
  | { ok: true; status: 'created' | 'claimed' | 'welcome_back' }
  | { ok: false; status: 'new'; nickname: string }
  | { ok: false; error: string };

export async function enter(nickname: string, pin: string, create: boolean): Promise<EnterResult> {
  if (!supabase) return { ok: false, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('player_enter', { p_nickname: nickname, p_pin: pin, p_create: create });
  debugLog('session.enter', { nickname, create, status: data?.status, error: error?.message ?? data?.error });
  if (error) return { ok: false, error: error.message };
  const d = data as { ok: boolean; status?: string; error?: string; token?: string; player_id?: string; nickname?: string; pin_upgrade?: boolean };
  if (d.ok && d.token && d.player_id) {
    write({ token: d.token, playerId: d.player_id, nickname: d.nickname ?? nickname, pinUpgrade: d.pin_upgrade === true });
    return { ok: true, status: d.status as 'created' | 'claimed' | 'welcome_back' };
  }
  if (d.status === 'new') return { ok: false, status: 'new', nickname: d.nickname ?? nickname };
  return { ok: false, error: d.error ?? 'Something went wrong' };
}

export async function rename(nickname: string): Promise<string | null> {
  const s = current;
  if (!supabase || !s) return 'Not signed in';
  const { data, error } = await supabase.rpc('player_rename', { p_token: s.token, p_nickname: nickname });
  debugLog('session.rename', { nickname, error: error?.message ?? data?.error });
  if (error) { handleAuthError(error.message); return error.message; }
  if (!data.ok) return data.error as string;
  write({ ...s, nickname: data.nickname as string });
  return null;
}

export async function signOut(): Promise<void> {
  const s = current;
  write(null);
  if (supabase && s) await supabase.rpc('player_sign_out', { p_token: s.token });
}

/** C3: ask the server whether this session's player still has a short PIN. Missing RPC (before 012) = no. */
export async function checkPinStatus(): Promise<void> {
  const s = current;
  if (!supabase || !s) return;
  const { data, error } = await supabase.rpc('player_pin_status', { p_token: s.token });
  debugLog('session.pinStatus', { upgrade: data?.pin_upgrade, error: error?.message });
  if (error) { handleAuthError(error.message); return; }
  const upgrade = (data as { pin_upgrade?: boolean })?.pin_upgrade === true;
  if (current && current.token === s.token && (current.pinUpgrade ?? false) !== upgrade) write({ ...current, pinUpgrade: upgrade });
}

/** P1/P5: set a new 6–12 digit PIN for the signed-in player. Returns an error message or null. */
export async function changePin(pin: string): Promise<string | null> {
  const s = current;
  if (!supabase || !s) return 'Not signed in';
  if (!PIN_RE.test(pin)) return 'PIN must be 6–12 digits.';
  const { data, error } = await supabase.rpc('player_change_pin', { p_token: s.token, p_new_pin: pin });
  debugLog('session.changePin', { ok: data?.ok, error: error?.message ?? data?.error });
  if (error) { handleAuthError(error.message); return error.message; }
  if (!data.ok) return data.error as string;
  if (current) write({ ...current, pinUpgrade: false });
  return null;
}

/** Call with any server error message; clears a dead session (C2) or flags a short PIN (C3). Returns true if it acted. */
export function handleAuthError(message: string): boolean {
  if (message.includes('choose a new PIN') && current) {
    debugLog('session.pinUpgradeRequired', {});
    write({ ...current, pinUpgrade: true });
    return true;
  }
  if (message.includes('Please sign in again')) {
    debugLog('session.expired', {});
    write(null);
    return true;
  }
  return false;
}
