import { useState, useSyncExternalStore } from 'react';
import { DUMPLING_FIELDS, MAX_DUMPLINGS_PER_VISIT, VISIT_FIELDS } from '../config/fields';
import { debugLog } from '../lib/debug';
import { emptyValues, validate, type FormErrors, type FormValues } from '../lib/formModel';
import { getUploadsInFlight, subscribeUploads } from '../lib/photos';
import { uuid } from '../lib/player';
import { submitVisit } from '../lib/submit';
import { FieldInput } from './FieldInput';

interface Props {
  playerId: string;
  nickname: string;
  disabled: boolean;
  onSubmitted: (visitId: string, summary: string) => void;
}

interface DumplingRow {
  rowId: string; // React key only, never sent
  values: FormValues;
}

const newRow = (): DumplingRow => ({ rowId: uuid(), values: emptyValues(DUMPLING_FIELDS) });

type Coords = { lat: number; lng: number } | null;

export function DumplingForm({ playerId, nickname, disabled, onSubmitted }: Props) {
  const [visit, setVisit] = useState<FormValues>(() => emptyValues(VISIT_FIELDS));
  const [coords, setCoords] = useState<Coords>(null);
  const [geoStatus, setGeoStatus] = useState<string>('');
  const [rows, setRows] = useState<DumplingRow[]>(() => [newRow()]);
  const [visitErrors, setVisitErrors] = useState<FormErrors>({});
  const [rowErrors, setRowErrors] = useState<Record<string, FormErrors>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Idempotency key: kept across retries of the SAME form, regenerated only after success.
  const [clientSubmissionId, setClientSubmissionId] = useState(uuid);
  const uploading = useSyncExternalStore(subscribeUploads, getUploadsInFlight);

  const updateRow = (rowId: string, key: string, v: string | number | null) =>
    setRows((rs) => rs.map((r) => (r.rowId === rowId ? { ...r, values: { ...r.values, [key]: v } } : r)));

  const locate = () => {
    if (!navigator.geolocation) { setGeoStatus('Location not available on this device'); return; }
    setGeoStatus('Locating…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const c = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) };
        setCoords(c);
        setGeoStatus(`📍 ${c.lat}, ${c.lng} (±${Math.round(p.coords.accuracy)} m)`);
        debugLog('geo.ok', { ...c, accuracy: p.coords.accuracy });
      },
      (e) => {
        setGeoStatus(`Couldn't get location: ${e.message}`);
        debugLog('geo.error', { code: e.code, message: e.message });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || uploading > 0) return; // one in-flight request per form; never before photos finish (F3)

    const ve = validate(VISIT_FIELDS, visit);
    const re: Record<string, FormErrors> = {};
    for (const r of rows) {
      const errs = validate(DUMPLING_FIELDS, r.values);
      if (Object.keys(errs).length) re[r.rowId] = errs;
    }
    setVisitErrors(ve);
    setRowErrors(re);
    const nErr = Object.keys(ve).length + Object.keys(re).length;
    debugLog('form.validate', { visitErrors: ve, rowErrors: re });
    if (nErr > 0) { setSubmitError('Fix the highlighted fields.'); return; }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const visitId = await submitVisit({
        playerId, nickname, clientSubmissionId, visit, coords, dumplings: rows.map((r) => r.values),
      });
      const total = rows.reduce((s, r) => s + Number(r.values.count), 0);
      onSubmitted(visitId, `${total} dumpling${total === 1 ? '' : 's'} at ${String(visit.restaurant_name).trim()}`);
      // Reset for the next restaurant; nickname lives outside this form and persists.
      setVisit(emptyValues(VISIT_FIELDS));
      setCoords(null);
      setGeoStatus('');
      setRows([newRow()]);
      setClientSubmissionId(uuid());
    } catch (err) {
      // Same clientSubmissionId is kept, so tapping Submit again is a safe retry.
      setSubmitError(`Submit failed: ${(err as Error).message}. Your entries are kept. Try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <section className="card">
        <h2>Restaurant</h2>
        {VISIT_FIELDS.map((f) => (
          <FieldInput key={f.key} field={f} idPrefix="visit" playerId={playerId} value={visit[f.key]} error={visitErrors[f.key]}
            onChange={(v) => setVisit((s) => ({ ...s, [f.key]: v }))} />
        ))}
        <div className="field">
          <button type="button" className="secondary" onClick={locate}>
            {coords ? 'Update pin' : 'Drop a pin at my location'}
          </button>
          {coords && <button type="button" className="link" onClick={() => { setCoords(null); setGeoStatus(''); }}>clear</button>}
          {geoStatus && <div className="help">{geoStatus}</div>}
        </div>
      </section>

      {rows.map((r, i) => (
        <section className="card" key={r.rowId}>
          <div className="card-head">
            <h2>Dumpling #{i + 1}</h2>
            {rows.length > 1 && (
              <button type="button" className="link danger" onClick={() => setRows((rs) => rs.filter((x) => x.rowId !== r.rowId))}>
                remove
              </button>
            )}
          </div>
          {DUMPLING_FIELDS.map((f) => (
            <FieldInput key={f.key} field={f} idPrefix={r.rowId} playerId={playerId} value={r.values[f.key]} error={rowErrors[r.rowId]?.[f.key]}
              onChange={(v) => updateRow(r.rowId, f.key, v)} />
          ))}
        </section>
      ))}

      {rows.length < MAX_DUMPLINGS_PER_VISIT && (
        <button type="button" className="secondary wide" onClick={() => setRows((rs) => [...rs, newRow()])}>
          + Add another dumpling kind
        </button>
      )}

      {submitError && <div className="banner error-banner">{submitError}</div>}
      <button type="submit" className="primary wide" disabled={disabled || submitting || uploading > 0}>
        {submitting ? 'Submitting…' : uploading > 0 ? `Waiting for ${uploading} photo${uploading === 1 ? '' : 's'}…` : 'Submit'}
      </button>
    </form>
  );
}
