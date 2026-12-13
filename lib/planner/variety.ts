import type { Candidate, PersonTarget, Slot } from "./types";

/** A main protein may fill this share of the meals before it starts to count against a recipe. */
const ANCHOR_FAIR_SHARE = 0.12;

export interface Served {
  dayIdx: number;
  slot: Slot;
  candidate: Candidate;
}

/**
 * How much a recipe counts against itself for being more of the same: the main protein or kind of dish of the last two
 * days, or a protein that already fills much of the plan. A protein someone asked for is exempt.
 */
export function varietyPenalty(c: Candidate, slot: Slot, dayIdx: number, served: readonly Served[], people: readonly PersonTarget[]): number {
  const spread = c.anchors.filter((a) => !people.some((p) => p.liked.has(a)));
  let penalty = 0;
  for (const s of served) {
    const ago = dayIdx - s.dayIdx;
    if (ago < 1 || ago > 2) continue;
    if (s.candidate.anchors.some((a) => spread.includes(a))) penalty += ago === 1 ? 1.2 : 0.5;
    if (s.slot !== slot) continue;
    if (s.candidate.family === c.family) penalty += ago === 1 ? 1.5 : 0.5;
    if (s.candidate.cuisine === c.cuisine && ago === 1) penalty += 0.5;
  }
  const uses = spread.map((a) => served.filter((s) => s.candidate.anchors.includes(a)).length);
  const share = Math.max(0, ...uses) / (served.length + 1);
  return penalty + Math.max(0, share - ANCHOR_FAIR_SHARE) * 15;
}
