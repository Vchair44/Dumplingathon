// =====================================================================
// STOMACH CAPACITY: rank titles shown next to every player in the feed.
// Taken from the passport's "Stomach Capacity" list. Edit names or thresholds
// here; nothing else needs to change.
//
//   min = dumplings eaten (counted, i.e. not denied) needed to hold that title.
//
// Invariants (assertRankConfig, run at startup):
//   R1. The first tier has min 0, so every player has a title.
//   R2. mins strictly increase, so each count maps to exactly one title.
// =====================================================================

export interface Tier { name: string; min: number }

export const STOMACH_TIERS: Tier[] = [
  { name: 'Tourist', min: 0 },
  { name: 'Novice', min: 5 },
  { name: 'Amateur', min: 10 },
  { name: 'Enthusiast', min: 20 },
  { name: 'Expert', min: 35 },
  { name: 'Pro', min: 50 },
  { name: 'Lord', min: 75 },
  { name: 'Demon', min: 100 },
  { name: 'Bottomless Pit', min: 150 },
  { name: 'Kirby', min: 200 },
  { name: 'Yes', min: 300 },
];

/** Title for a dumpling count, plus the next title and how many more it takes (null at the top). */
export function stomachTier(count: number): { tier: Tier; next: Tier | null; toNext: number } {
  let i = 0;
  while (i + 1 < STOMACH_TIERS.length && count >= STOMACH_TIERS[i + 1].min) i++;
  const next = STOMACH_TIERS[i + 1] ?? null;
  return { tier: STOMACH_TIERS[i], next, toNext: next ? next.min - count : 0 };
}

export function assertRankConfig(): void {
  if (STOMACH_TIERS[0]?.min !== 0) throw new Error('ranks.ts: the first tier must have min 0 (R1)');
  for (let i = 1; i < STOMACH_TIERS.length; i++) {
    if (!(STOMACH_TIERS[i].min > STOMACH_TIERS[i - 1].min)) throw new Error(`ranks.ts: "${STOMACH_TIERS[i].name}" must need more than "${STOMACH_TIERS[i - 1].name}" (R2)`);
  }
}
