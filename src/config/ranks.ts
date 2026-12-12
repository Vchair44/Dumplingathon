// =====================================================================
// STOMACH CAPACITY: rank titles shown next to every player in the feed.
// Taken from the passport's "Stomach Capacity" list. Edit names or percentages
// here; nothing else needs to change.
//
// Titles SCALE with the game, like the rank bar:
//   scale = max(30, the leader's dumpling count)
//   a title needs  ceil(pct% of scale)  counted (non-denied) dumplings.
// So at the start "Yes" = 30 dumplings; once the leader has eaten 50, "Yes" = 50 and
// every other title stretches proportionally. The leader is always "Yes" (once ≥ 30).
// Titles can go DOWN as the leader pulls ahead (or after a denial): that's intended.
//
// Invariants (assertRankConfig, run at startup):
//   R1. The first tier has pct 0, so every player has a title.
//   R2. pcts strictly increase, so each count maps to exactly one title.
//   R3. The last tier has pct 100: reaching the scale (the leader's count) = top title.
// =====================================================================

export const RANK_SCALE_MIN = 30; // must match the rank bar (Feed.tsx rankMax)

export interface Tier { name: string; pct: number }

export const STOMACH_TIERS: Tier[] = [
  { name: 'Tourist', pct: 0 },
  { name: 'Novice', pct: 10 },
  { name: 'Amateur', pct: 20 },
  { name: 'Enthusiast', pct: 30 },
  { name: 'Expert', pct: 40 },
  { name: 'Pro', pct: 50 },
  { name: 'Lord', pct: 60 },
  { name: 'Demon', pct: 70 },
  { name: 'Bottomless Pit', pct: 80 },
  { name: 'Kirby', pct: 90 },
  { name: 'Yes', pct: 100 },
];

/** Dumplings needed for a tier at this scale. Integer math first, so 10% of 30 is exactly 3. */
export function tierMin(t: Tier, scale: number): number {
  return Math.ceil((t.pct * scale) / 100);
}

/** Title for a dumpling count at the current scale, plus the next title and how many more it takes (null at the top). */
export function stomachTier(count: number, scale: number): { tier: Tier; next: Tier | null; toNext: number } {
  let i = 0;
  while (i + 1 < STOMACH_TIERS.length && count >= tierMin(STOMACH_TIERS[i + 1], scale)) i++;
  const next = STOMACH_TIERS[i + 1] ?? null;
  return { tier: STOMACH_TIERS[i], next, toNext: next ? tierMin(next, scale) - count : 0 };
}

export function assertRankConfig(): void {
  if (STOMACH_TIERS[0]?.pct !== 0) throw new Error('ranks.ts: the first tier must have pct 0 (R1)');
  for (let i = 1; i < STOMACH_TIERS.length; i++) {
    if (!(STOMACH_TIERS[i].pct > STOMACH_TIERS[i - 1].pct)) throw new Error(`ranks.ts: "${STOMACH_TIERS[i].name}" must have a higher pct than "${STOMACH_TIERS[i - 1].name}" (R2)`);
  }
  if (STOMACH_TIERS[STOMACH_TIERS.length - 1].pct !== 100) throw new Error('ranks.ts: the last tier must have pct 100 (R3)');
}
