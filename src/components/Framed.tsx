import type { ReactNode } from 'react';

/**
 * Passport-style lattice corners (art lifted from the dumpling crawl passport cover).
 * /corner.webp is an alpha mask, so the colour comes from CSS (--frame); the other
 * three corners are mirrored copies of the top-left one.
 */
export function Framed({ children, className, as: Tag = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'header' }) {
  return (
    <Tag className={`framed ${className ?? ''}`}>
      <span className="corner tl" aria-hidden /><span className="corner tr" aria-hidden />
      <span className="corner bl" aria-hidden /><span className="corner br" aria-hidden />
      {children}
    </Tag>
  );
}
