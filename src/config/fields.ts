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
}

// Columns the DB actually has (excluding lat/lng, handled by the location button).
export const VISIT_COLUMNS = ['restaurant_name', 'location_text', 'notes', 'photo_path'] as const;
export const DUMPLING_COLUMNS = ['name', 'count', 'final_rating', 'notes', 'photo_path'] as const;

export const VISIT_FIELDS: FieldDef[] = [
  { key: 'restaurant_name', label: 'Restaurant', type: 'text', storage: 'column', required: true, max: 120, placeholder: 'e.g. Din Tai Fung' },
  { key: 'photo_path', label: 'Restaurant photo', type: 'photo', storage: 'column' },
  { key: 'location_text', label: 'Location / address', type: 'text', storage: 'column', max: 200, placeholder: 'Optional' },
  { key: 'notes', label: 'Notes', type: 'textarea', storage: 'column', max: 2000 },
];

export const DUMPLING_FIELDS: FieldDef[] = [
  { key: 'photo_path', label: 'Dumpling photo', type: 'photo', storage: 'column' },
  { key: 'name', label: 'Dumpling', type: 'text', storage: 'column', required: true, max: 80, placeholder: 'e.g. Pork XLB' },
  { key: 'count', label: 'How many did you eat?', type: 'int', storage: 'column', required: true, min: 1, max: 500 },
  { key: 'flavor', label: 'Flavor', type: 'rating', storage: 'extras' },
  { key: 'structure', label: 'Structure', type: 'rating', storage: 'extras' },
  { key: 'holdableness', label: 'Holdableness', type: 'rating', storage: 'extras' },
  { key: 'heat', label: 'Heat (spice)', type: 'rating', storage: 'extras' },
  { key: 'final_rating', label: 'Final rating', type: 'rating', storage: 'column', required: true },
  { key: 'notes', label: 'Notes', type: 'textarea', storage: 'column', max: 2000 },
];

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
