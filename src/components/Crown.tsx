import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CrownTier } from '../lib/bingo';
import { debugLog } from '../lib/debug';

export const CROWN_TIPS: Record<CrownTier, string> = {
  silver: 'Blackout!',               // all 16 squares
  gold: 'Completionist much?',       // every challenge
};

/**
 * Glowing crown (014): silver for a blackout, gold for every challenge done (crownTier in lib/bingo).
 * Hover (desktop) or tap (phones) shows its tip. The bubble is position: fixed so the clipped name/chip it sits in
 * (overflow: hidden, ellipsis) can't cut it off; it is portalled to <body>. A tap doesn't reach the button/row around it.
 */
export function Crown({ tier = 'gold' }: { tier?: CrownTier }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const tip = CROWN_TIPS[tier];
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
    debugLog('crown.tap', { tier });
    show();
  };
  return (
    <span ref={ref} className={`crown ${tier}`} role="img" aria-label={`${tier === 'gold' ? 'Gold' : 'Silver'} crown: ${tip}`}
      onClick={tap} onMouseEnter={show} onMouseLeave={() => setAt(null)}>
      <span className="crown-glyph" aria-hidden>👑</span>
      {/* Portal: the crown's CSS filter would otherwise make position: fixed relative to the crown (and grey the bubble). */}
      {at && createPortal(<span className="crown-tip" role="tooltip" style={{ left: at.x, top: at.y }}>{tip}</span>, document.body)}
    </span>
  );
}

/** Renders nothing without a crown. */
export function CrownFor({ tier }: { tier: CrownTier | null | undefined }) {
  return tier ? <Crown tier={tier} /> : null;
}
