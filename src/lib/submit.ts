import { DUMPLING_FIELDS, VISIT_FIELDS } from '../config/fields';
import { debugLog } from './debug';
import { toPayload, type FormValues } from './formModel';
import { getSession, handleAuthError } from './session';
import { supabase } from './supabase';

// replacesEntryId: in an edit, the old entry this row came from, so its bingo squares follow it (011 D3).
export interface DumplingValues { values: FormValues; replacesEntryId: string | null }

export interface VisitInput {
  visit: FormValues;
  coords: { lat: number; lng: number } | null;
  dumplings: DumplingValues[];
}

function payload(input: VisitInput) {
  return {
    p_visit: { ...toPayload(VISIT_FIELDS, input.visit), ...(input.coords ?? {}) },
    p_dumplings: input.dumplings.map((d) => ({
      ...toPayload(DUMPLING_FIELDS, d.values),
      ...(d.replacesEntryId ? { replaces_entry_id: d.replacesEntryId } : {}),
    })),
  };
}

async function call(fn: 'submit_visit' | 'edit_visit', args: Record<string, unknown>): Promise<string> {
  const s = getSession();
  if (!supabase) throw new Error('Supabase not configured');
  if (!s) throw new Error('Sign in first.');
  debugLog(`rpc.${fn}.request`, args);
  const t0 = performance.now();
  const { data, error } = await supabase.rpc(fn, { p_token: s.token, ...args });
  const ms = Math.round(performance.now() - t0);
  if (error) {
    debugLog(`rpc.${fn}.error`, { ms, ...error });
    handleAuthError(error.message);
    throw new Error(error.message);
  }
  if (typeof data !== 'string') throw new Error('Unexpected response from server');
  debugLog(`rpc.${fn}.ok`, { ms, visitId: data });
  return data;
}

/** New visit. Reuse clientSubmissionId on retry → no duplicate (I4). */
export const submitVisit = (input: VisitInput, clientSubmissionId: string) =>
  call('submit_visit', { p_client_submission_id: clientSubmissionId, ...payload(input) });

/** Edit + resubmit a denied visit (R1). */
export const editVisit = (visitId: string, input: VisitInput) =>
  call('edit_visit', { p_visit_id: visitId, ...payload(input) });
