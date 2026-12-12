import { useEffect, useRef, useState } from 'react';
import { uploadPhoto } from '../lib/photos';
import { debugLog } from '../lib/debug';
import { BlurCover, Photo } from './Photo';

interface Props {
  id: string;
  value: string | null; // storage path once uploaded
  playerId: string;
  onChange: (path: string | null) => void;
  blur?: boolean;                        // B1: undefined = no blur option offered
  onBlurChange?: (blur: boolean) => void;
}

type State = { kind: 'idle' } | { kind: 'working' } | { kind: 'error'; message: string };

/**
 * Upload starts as soon as a photo is picked, so Submit is instant later.
 * No `capture` attribute: phones offer both "Take photo" and "Choose from library".
 */
export function PhotoInput({ id, value, playerId, onChange, blur, onBlurChange }: Props) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [preview, setPreview] = useState<string | null>(null);
  const pickSeq = useRef(0); // ignore results of superseded picks
  const inputRef = useRef<HTMLInputElement>(null);

  // Form reset (value → null) clears the local preview.
  useEffect(() => {
    if (value === null) {
      setPreview((p) => { if (p) URL.revokeObjectURL(p); return null; });
      setState((s) => (s.kind === 'working' ? s : { kind: 'idle' }));
    }
  }, [value]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    const seq = ++pickSeq.current;
    setState({ kind: 'working' });
    onChange(null);
    try {
      const { path, blob } = await uploadPhoto(file, playerId);
      if (seq !== pickSeq.current) return; // a newer pick won
      setPreview(URL.createObjectURL(blob));
      setState({ kind: 'idle' });
      onChange(path);
    } catch (e) {
      if (seq !== pickSeq.current) return;
      setState({ kind: 'error', message: (e as Error).message });
    } finally {
      if (inputRef.current) inputRef.current.value = ''; // allow re-picking the same file
    }
  };


  return (
    <div className="photo-input">
      {preview
        ? (blur ? <BlurCover><img src={preview} alt="" className="photo-preview" /></BlurCover> : <img src={preview} alt="" className="photo-preview" />)
        : value && <Photo key={`${value}-${blur}`} path={value} className="photo-preview" link={false} blur={blur} />}
      <label htmlFor={id} className={`secondary photo-btn ${state.kind === 'working' ? 'busy' : ''}`}>
        {state.kind === 'working' ? 'Uploading…' : value ? '📷 Replace photo' : '📷 Take / choose photo'}
      </label>
      <input ref={inputRef} id={id} type="file" accept="image/*" className="visually-hidden"
        disabled={state.kind === 'working'} onChange={(e) => void onPick(e.target.files?.[0])} />
      {value && state.kind !== 'working' && (
        <button type="button" className="link" onClick={() => { pickSeq.current++; onChange(null); }}>remove</button>
      )}
      {value && onBlurChange && (
        <label className="blur-toggle">
          <input type="checkbox" checked={!!blur}
            onChange={(e) => { debugLog('photo.blur.toggle', { id, blur: e.target.checked }); onBlurChange(e.target.checked); }} />
          🙈 Blur this photo <span className="help">(people tap to see it)</span>
        </label>
      )}
      {state.kind === 'error' && <div className="error">{state.message}</div>}
    </div>
  );
}
