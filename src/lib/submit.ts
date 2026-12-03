import { DUMPLING_FIELDS, VISIT_FIELDS } from '../config/fields';
import { debugLog } from './debug';
import { toPayload, type FormValues } from './formModel';
import { supabase } from './supabase';

export interface SubmitInput {
  playerId: string;
  nickname: string;
  clientSubmissionId: string; // reuse on retry → no duplicate (schema invariant I4)
  visit: FormValues;
  coords: { lat: number; lng: number } | null;
  dumplings: FormValues[];
}

/** Calls the single write path (submit_visit RPC). Returns the visit id. */
export async function submitVisit(input: SubmitInput): Promise<string> {
  if (!supabase) throw new Error('Supabase not configured');

  const args = {
    p_player_id: input.playerId,
    p_nickname: input.nickname.trim(),
    p_client_submission_id: input.clientSubmissionId,
    p_visit: { ...toPayload(VISIT_FIELDS, input.visit), ...(input.coords ?? {}) },
    p_dumplings: input.dumplings.map((d) => toPayload(DUMPLING_FIELDS, d)),
  };

  debugLog('rpc.submit_visit.request', args);
  const started = performance.now();
  const { data, error } = await supabase.rpc('submit_visit', args);
  const ms = Math.round(performance.now() - started);

  if (error) {
    debugLog('rpc.submit_visit.error', { ms, ...error });
    throw new Error(error.message);
  }
  if (typeof data !== 'string') {
    debugLog('rpc.submit_visit.bad_response', { ms, data });
    throw new Error('Unexpected response from server');
  }
  debugLog('rpc.submit_visit.ok', { ms, visitId: data });
  return data;
}
