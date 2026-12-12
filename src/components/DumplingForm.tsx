import { useEffect, useState, useSyncExternalStore } from 'react';
import { DUMPLING_FIELDS, MAX_DUMPLINGS_PER_VISIT, VISIT_FIELDS } from '../config/fields';
import type { BingoOption } from '../lib/bingo';
import { debugLog } from '../lib/debug';
import { usePinDrop } from '../lib/geo';
import { blurKey, emptyValues, validate, type FormErrors, type FormValues } from '../lib/formModel';
import { getUploadsInFlight, subscribeUploads } from '../lib/photos';
import { uuid } from '../lib/player';
import { editVisit, submitVisit, type DumplingValues } from '../lib/submit';
import { FieldInput } from './FieldInput';

type Coords = { lat: number; lng: number } | null;

interface Row extends DumplingValues { rowId: string }
const newRow = (bingoPosition: number | null = null): Row =>
  ({ rowId: uuid(), values: emptyValues(DUMPLING_FIELDS), bingoPosition });

export interface EditSeed {
  visitId: string;
  denied: boolean;   // hosts denied it (button says "Resubmit") vs a plain edit ("Save changes")
  visit: FormValues;
  coords: Coords;
  dumplings: DumplingValues[];
}

interface Props {
  playerId: string;
  disabled: boolean;
  disabledNote?: string;                                  // shown under the greyed-out Submit (e.g. game paused)
  bingo: BingoOption[];                                   // empty if no locked board
  preselect?: { position: number; nonce: number } | null; // "log a dumpling for this square"
  edit?: EditSeed;                                        // edit mode (any own visit, E1)
  onSubmitted: (visitId: string, summary: string) => void;
  onCancel?: () => void;
}

export function DumplingForm({ playerId, disabled, disabledNote, bingo, preselect, edit, onSubmitted, onCancel }: Props) {
  const [visit, setVisit] = useState<FormValues>(() => edit?.visit ?? emptyValues(VISIT_FIELDS));
  const [coords, setCoords] = useState<Coords>(edit?.coords ?? null);
  const geo = usePinDrop();
  const geoStatus = geo.status;
  const [rows, setRows] = useState<Row[]>(() =>
    edit ? edit.dumplings.map((d) => ({ ...d, rowId: uuid() })) : [newRow()]);
  const [visitErrors, setVisitErrors] = useState<FormErrors>({});
  const [rowErrors, setRowErrors] = useState<Record<string, FormErrors>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [clientSubmissionId, setClientSubmissionId] = useState(uuid);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);

  // "Log a dumpling for this square" from the Bingo tab: attach to the first free row.
  useEffect(() => {
    if (!preselect) return;
    setRows((rs) => {
      const i = rs.findIndex((r) => r.bingoPosition === null);
      if (i === -1) return [...rs, newRow(preselect.position)];
      return rs.map((r, k) => (k === i ? { ...r, bingoPosition: preselect.position } : r));
    });
  }, [preselect]);

  const updateRow = (rowId: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));

  const locate = () => geo.drop((p) => {
    setCoords({ lat: p.lat, lng: p.lng });
    setVisit((v) => ({
      ...v,
      location_text: String(v.location_text ?? '').trim() ? v.location_text : (p.address ?? ''),
      restaurant_name: String(v.restaurant_name ?? '').trim() ? v.restaurant_name : (p.placeName ?? ''),
    }));
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) { debugLog('submit.blocked', { reason: disabledNote ?? 'disabled' }); return; } // F4: never submit while frozen (server blocks too)
    if (submitting || uploading > 0) return; // one in-flight request; never before photos finish (F3)
    const ve = validate(VISIT_FIELDS, visit);
    const re: Record<string, FormErrors> = {};
    for (const r of rows) {
      const errs = validate(DUMPLING_FIELDS, r.values);
      if (Object.keys(errs).length) re[r.rowId] = errs;
    }
    setVisitErrors(ve);
    setRowErrors(re);
    debugLog('form.validate', { visitErrors: ve, rowErrors: re });
    if (Object.keys(ve).length + Object.keys(re).length > 0) { setSubmitError('Fix the highlighted fields.'); return; }

    setSubmitting(true);
    setSubmitError(null);
    const input = { visit, coords, dumplings: rows.map(({ values, bingoPosition }) => ({ values, bingoPosition })) };
    try {
      const visitId = edit ? await editVisit(edit.visitId, input) : await submitVisit(input, clientSubmissionId);
      const total = rows.reduce((s, r) => s + Number(r.values.count), 0);
      onSubmitted(visitId, `${total} dumpling${total === 1 ? '' : 's'} at ${String(visit.restaurant_name).trim()}`);
      if (!edit) {
        setVisit(emptyValues(VISIT_FIELDS));
        setCoords(null);
        geo.clear();
        setRows([newRow()]);
        setClientSubmissionId(uuid());
      }
    } catch (err) {
      setSubmitError(`${edit ? 'Save' : 'Submit'} failed: ${(err as Error).message.replace(/\.?$/, '.')} Your entries are kept. Try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  const used = new Set(rows.map((r) => r.bingoPosition).filter((p): p is number => p !== null));

  return (
    <form onSubmit={handleSubmit} noValidate>
      <section className="card">
        {VISIT_FIELDS.map((f) => (
          <div key={f.key}>
            <FieldInput field={f} idPrefix="visit" playerId={playerId} value={visit[f.key] as string | number | null} error={visitErrors[f.key]}
              onChange={(v) => setVisit((s) => ({ ...s, [f.key]: v }))}
              blur={visit[blurKey(f.key)] === true} onBlurChange={(b) => setVisit((s) => ({ ...s, [blurKey(f.key)]: b }))} />
            {f.key === 'location_text' && (
              <div className="field">
                <button type="button" className="secondary" onClick={locate}>
                  {coords ? '📍 Update my location' : '📍 Use my location'}
                </button>
                {coords && <button type="button" className="link" onClick={() => { setCoords(null); geo.clear(); }}>clear pin</button>}
                {geoStatus && <div className="help">{geoStatus}</div>}
              </div>
            )}
          </div>
        ))}
      </section>

      {rows.map((r, i) => (
        <section className="card" key={r.rowId}>
          {rows.length > 1 && (
            <div className="card-head">
              <span className="help">Dumpling {i + 1} of {rows.length}</span>
              <button type="button" className="link danger" onClick={() => setRows((rs) => rs.filter((x) => x.rowId !== r.rowId))}>remove</button>
            </div>
          )}
          {DUMPLING_FIELDS.map((f) => (
            <FieldInput key={f.key} field={f} idPrefix={r.rowId} playerId={playerId} value={r.values[f.key] as string | number | null}
              error={rowErrors[r.rowId]?.[f.key]}
              onChange={(v) => updateRow(r.rowId, { values: { ...r.values, [f.key]: v } })}
              blur={r.values[blurKey(f.key)] === true}
              onBlurChange={(b) => updateRow(r.rowId, { values: { ...r.values, [blurKey(f.key)]: b } })} />
          ))}
          {bingo.length > 0 && (
            <div className="field">
              <label className="field-label" htmlFor={`${r.rowId}-bingo`}>🎯 Counts for a bingo square <span className="opt">(optional)</span></label>
              <select id={`${r.rowId}-bingo`} value={r.bingoPosition ?? ''}
                onChange={(e) => updateRow(r.rowId, { bingoPosition: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">None</option>
                {bingo.map((o) => (
                  <option key={o.position} value={o.position} disabled={used.has(o.position) && r.bingoPosition !== o.position}>
                    {o.requires ? '🥟 ' : ''}#{o.number} {o.text.slice(0, 60)}{o.done ? ' ✓' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>
      ))}

      {rows.length < MAX_DUMPLINGS_PER_VISIT && (
        <button type="button" className="secondary wide" onClick={() => setRows((rs) => [...rs, newRow()])}>
          + Add another dumpling kind
        </button>
      )}

      {submitError && <div className="banner error-banner">{submitError}</div>}
      <button type="submit" className={`primary wide ${disabled && disabledNote ? 'paused' : ''}`} disabled={disabled || submitting || uploading > 0}>
        {submitting ? 'Submitting…' : uploading > 0 ? `Waiting for ${uploading} photo${uploading === 1 ? '' : 's'}…` : edit ? (edit.denied ? 'Resubmit' : 'Save changes') : 'Submit'}
      </button>
      {disabled && disabledNote && <p className="help submit-note">{disabledNote}</p>}
      {onCancel && <button type="button" className="link" onClick={onCancel}>cancel</button>}
    </form>
  );
}
