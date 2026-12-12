// =====================================================================
// FORM CONFIG — edit this file to add/remove/rename fields.
//
//   storage: 'column'  → a real DB column. Only keys listed in
//                        VISIT_COLUMNS / DUMPLING_COLUMNS below are allowed
//                        (they must match the DB schema + submit_visit).
//   storage: 'extras'  → stored in the row's `extras` JSON object. Add as many
//                        of these as you like with NO database change.
//
// assertFieldConfig() runs at startup and throws if this file is inconsistent.
// =====================================================================

export type FieldType = 'text' | 'textarea' | 'int' | 'rating' | 'photo';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  storage: 'column' | 'extras';
  required?: boolean;
  placeholder?: string;
  help?: string;
  min?: number; // int only
  max?: number; // int only; text/textarea: max length
  emoji?: string; // rating only: the icon shown 1–5 times (input + feed)
}

// Columns the DB actually has (excluding lat/lng, handled by the location button).
export const VISIT_COLUMNS = ['restaurant_name', 'location_text', 'notes', 'photo_path'] as const;
export const DUMPLING_COLUMNS = ['name', 'count', 'final_rating', 'notes', 'photo_path'] as const;

// The "📍 Use my location" button is rendered right after location_text (above notes).
export const VISIT_FIELDS: FieldDef[] = [
  { key: 'restaurant_name', label: 'Restaurant', type: 'text', storage: 'column', required: true, max: 120, placeholder: 'e.g. Din Tai Fung' },
  { key: 'photo_path', label: 'Restaurant photo', type: 'photo', storage: 'column' },
  { key: 'location_text', label: 'Location / address', type: 'text', storage: 'column', max: 200, placeholder: 'Optional, or use the button below' },
  { key: 'notes', label: 'Notes', type: 'textarea', storage: 'column', max: 2000 },
];

// Rating emojis are placeholders until the final assets arrive: change `emoji` here.
export const DUMPLING_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Dumpling kind', type: 'text', storage: 'column', required: true, max: 80, placeholder: 'e.g. Pork XLB' },
  { key: 'photo_path', label: 'Dumpling photo', type: 'photo', storage: 'column' },
  { key: 'count', label: 'How many did you eat?', type: 'int', storage: 'column', required: true, min: 1, max: 500 },
  { key: 'flavor', label: 'Flavor', type: 'rating', storage: 'extras', emoji: '😋' },
  { key: 'structure', label: 'Structure', type: 'rating', storage: 'extras', emoji: '🧱' },
  { key: 'holdableness', label: 'Holdableness', type: 'rating', storage: 'extras', emoji: '🤲' },
  { key: 'heat', label: 'Heat (spice)', type: 'rating', storage: 'extras', emoji: '🌶️' },
  { key: 'final_rating', label: 'Final rating', type: 'rating', storage: 'column', required: true, emoji: '⭐' },
  { key: 'notes', label: 'Notes', type: 'textarea', storage: 'column', max: 2000, placeholder: 'Why is this a dumpling? e.g. "this is a dumpling because Winni said so"' },
];

/** Rating fields stored in extras, for showing ratings in the feed. */
export const EXTRA_RATINGS = DUMPLING_FIELDS.filter((f) => f.type === 'rating' && f.storage === 'extras');
export const FINAL_EMOJI = DUMPLING_FIELDS.find((f) => f.key === 'final_rating')?.emoji ?? '⭐';

export const MAX_DUMPLINGS_PER_VISIT = 30; // must match submit_visit()

export function assertFieldConfig(): void {
  const check = (name: string, fields: FieldDef[], columns: readonly string[]) => {
    const seen = new Set<string>();
    for (const f of fields) {
      if (seen.has(f.key)) throw new Error(`[fields.ts] ${name}: duplicate key "${f.key}"`);
      seen.add(f.key);
      if (f.storage === 'column' && !columns.includes(f.key))
        throw new Error(`[fields.ts] ${name}: "${f.key}" is storage:'column' but not a DB column. Use storage:'extras' or add the column to schema.sql + submit_visit().`);
      if (f.storage === 'extras' && columns.includes(f.key))
        throw new Error(`[fields.ts] ${name}: "${f.key}" collides with a DB column name; rename it.`);
    }
    // Required DB columns must have a field, or inserts will fail.
    // Must match what submit_visit() rejects when missing.
    const required = name === 'VISIT_FIELDS' ? ['restaurant_name'] : ['name', 'count', 'final_rating'];
    for (const k of required)
      if (!fields.some((f) => f.key === k && f.storage === 'column' && f.required))
        throw new Error(`[fields.ts] ${name}: "${k}" must exist with storage:'column' and required:true`);
  };
  check('VISIT_FIELDS', VISIT_FIELDS, VISIT_COLUMNS);
  check('DUMPLING_FIELDS', DUMPLING_FIELDS, DUMPLING_COLUMNS);
}
