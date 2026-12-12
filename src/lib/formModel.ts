import type { FieldDef } from '../config/fields';

/**
 * Raw form state: strings for text/int inputs, number|null for ratings.
 * A photo field `x_path` also has a boolean `x_blur` (B1), see blurKey().
 */
export type FormValues = Record<string, string | number | boolean | null>;

/** Form/DB key holding the blur flag for a photo field: photo_path → photo_blur. */
export const blurKey = (photoKey: string) => photoKey.replace(/_path$/, '') + '_blur';
export type FormErrors = Record<string, string>;

export function emptyValues(fields: FieldDef[]): FormValues {
  const v: FormValues = {};
  for (const f of fields) v[f.key] = f.type === 'rating' ? null : '';
  return v;
}

export function validate(fields: FieldDef[], values: FormValues): FormErrors {
  const errors: FormErrors = {};
  for (const f of fields) {
    const raw = values[f.key];
    const isBlank = raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');
    if (isBlank) {
      if (f.required) errors[f.key] = f.type === 'photo' ? 'Photo required' : 'Required';
      continue;
    }
    switch (f.type) {
      case 'text':
      case 'textarea':
        if (f.max !== undefined && String(raw).trim().length > f.max) errors[f.key] = `Max ${f.max} characters`;
        break;
      case 'int': {
        const s = String(raw).trim();
        if (!/^\d+$/.test(s)) { errors[f.key] = 'Whole number only'; break; }
        const n = Number(s);
        if (f.min !== undefined && n < f.min) errors[f.key] = `At least ${f.min}`;
        else if (f.max !== undefined && n > f.max) errors[f.key] = `At most ${f.max}`;
        break;
      }
      case 'photo':
        if (typeof raw !== 'string') errors[f.key] = 'Photo missing';
        break;
      case 'rating':
        if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 5) errors[f.key] = 'Pick 1–5';
        break;
    }
  }
  return errors;
}

/**
 * Split validated values into DB columns + extras.
 * Blank optional values are omitted entirely (not sent as "" or null).
 */
export function toPayload(fields: FieldDef[], values: FormValues): Record<string, unknown> & { extras: Record<string, unknown> } {
  const out: Record<string, unknown> & { extras: Record<string, unknown> } = { extras: {} };
  for (const f of fields) {
    const raw = values[f.key];
    if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) continue;
    const v = f.type === 'int' ? Number(String(raw).trim()) : typeof raw === 'string' ? raw.trim() : raw;
    if (f.storage === 'column') out[f.key] = v;
    else out.extras[f.key] = v;
    if (f.type === 'photo' && values[blurKey(f.key)] === true) {
      if (f.storage === 'column') out[blurKey(f.key)] = true;
      else out.extras[blurKey(f.key)] = true;
    }
  }
  return out;
}
