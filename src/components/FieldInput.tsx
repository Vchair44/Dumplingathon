import type { FieldDef } from '../config/fields';
import { PhotoInput } from './PhotoInput';

interface Props {
  field: FieldDef;
  value: string | number | null;
  error?: string;
  onChange: (v: string | number | null) => void;
  idPrefix: string;
  playerId: string;
  blur?: boolean;                          // photo fields only (B1)
  onBlurChange?: (blur: boolean) => void;
}

/** Renders one config-driven field. Add new FieldTypes here. */
export function FieldInput({ field, value, error, onChange, idPrefix, playerId, blur, onBlurChange }: Props) {
  const id = `${idPrefix}-${field.key}`;
  const label = (
    <label htmlFor={id} className="field-label">
      {field.emoji && <span aria-hidden>{field.emoji} </span>}{field.label}
      {field.required ? <span className="req"> *</span> : <span className="opt"> (optional)</span>}
    </label>
  );

  let input;
  switch (field.type) {
    case 'text':
      input = (
        <input id={id} type="text" value={(value as string) ?? ''} placeholder={field.placeholder}
          maxLength={field.max} onChange={(e) => onChange(e.target.value)} />
      );
      break;
    case 'textarea':
      input = (
        <textarea id={id} rows={2} value={(value as string) ?? ''} placeholder={field.placeholder}
          maxLength={field.max} onChange={(e) => onChange(e.target.value)} />
      );
      break;
    case 'int':
      input = (
        <input id={id} type="number" inputMode="numeric" min={field.min} max={field.max} step={1}
          value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
      );
      break;
    case 'photo':
      input = <PhotoInput id={id} playerId={playerId} value={(value as string | null) || null} onChange={onChange}
        blur={blur} onBlurChange={onBlurChange} />;
      break;
    case 'rating':
      input = (
        <div id={id} className="rating" role="radiogroup" aria-label={field.label}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`}
              className={typeof value === 'number' && n <= value ? 'on' : ''}
              // Tapping the selected value again clears it (optional ratings only).
              onClick={() => onChange(value === n && !field.required ? null : n)}>
              {field.emoji ?? n}
            </button>
          ))}
          <span className="rating-num">{typeof value === 'number' ? `${value}/5` : ''}</span>
        </div>
      );
      break;
  }

  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      {label}
      {input}
      {field.help && <div className="help">{field.help}</div>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
