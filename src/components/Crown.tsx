import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { debugLog } from '../lib/debug';

export const CROWN_TIP = 'Completionist much?';

/**
 * 👑 for a player with a current blackout (014). It glows; hovering (desktop) or tapping (phones)
 * shows "Completionist much?". The bubble is position: fixed so the clipped name/chip it sits in
 * (overflow: hidden, ellipsis) can't cut it off. A tap doesn't reach the button/row around it.
 */
export function Crown() {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ x: Math.min(Math.max(r.left + r.width / 2, 80), window.innerWidth - 80), y: r.bottom + 6 });
  };
  useEffect(() => {
    if (!at) return;
    const t = setTimeout(() => setAt(null), 1800);
    const hide = () => setAt(null);
    window.addEventListener('scroll', hide, true);
    return () => { clearTimeout(t); window.removeEventListener('scroll', hide, true); };
  }, [at]);
  const tap = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    debugLog('crown.tap', {});
    show();
  };
  return (
    <span ref={ref} className="crown" role="img" aria-label={CROWN_TIP} onClick={tap} onMouseEnter={show} onMouseLeave={() => setAt(null)}>
      👑
      {at && <span className="crown-tip" role="tooltip" style={{ left: at.x, top: at.y }}>{CROWN_TIP}</span>}
    </span>
  );
}
