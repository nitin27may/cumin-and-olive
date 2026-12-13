import { dietAllows } from "./diet";
import { dailyKcalOf, SLOT_WEIGHT } from "./energy";
import type { Candidate, PersonTarget, PlanInput, Slot } from "./types";

/** The hard rules and portion maths shared by the generator, the meal composer and the feasibility check. */

export const WEEKNIGHT_ACTIVE_MIN = 20;
export const MIN_SERVINGS = 0.5;
export const MAX_SERVINGS = 2;
const KCAL_SLACK = 1.3;

export function roundToQuarter(n: number): number {
  return Math.round(n * 4) / 4;
}

export function clampServings(n: number): number {
  return Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, roundToQuarter(n)));
}

/** 0 = Sunday ... 6 = Saturday, computed in UTC so time zones cannot shift the date. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isWeeknight(date: string): boolean {
  const d = weekday(date);
  return d >= 1 && d <= 5;
}

export function slotShares(mealTypes: readonly Slot[]): Record<string, number> {
  const total = mealTypes.reduce((sum, s) => sum + SLOT_WEIGHT[s], 0) || 1;
  return Object.fromEntries(mealTypes.map((s) => [s, SLOT_WEIGHT[s] / total]));
}

/** Quarter-serving portions that bring each person close to their share of the day's targets. */
export function portionsFor(candidate: Candidate, people: readonly PersonTarget[], share: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of people) {
    const byProtein = candidate.perServing.protein_g > 0 ? (p.proteinTargetG * share) / candidate.perServing.protein_g : 1;
    let s = byProtein;
    if (p.kcalTarget && candidate.perServing.kcal > 0) {
      const byKcal = (dailyKcalOf(p) * share * KCAL_SLACK) / candidate.perServing.kcal;
      s = Math.min(s, Math.max(MIN_SERVINGS, byKcal));
    }
    out[p.id] = clampServings(s);
  }
  return out;
}

/**
 * Hands-on minutes allowed on this date, or null for no limit. A weekday or weekend limit wins over the single
 * `maxActiveMin`, which wins over the default of 20 minutes on weeknights.
 */
export function activeLimit(date: string, input: Pick<PlanInput, "maxActiveMin" | "weekdayMaxActiveMin" | "weekendMaxActiveMin">): number | null {
  if (isWeeknight(date)) return input.weekdayMaxActiveMin ?? input.maxActiveMin ?? WEEKNIGHT_ACTIVE_MIN;
  return input.weekendMaxActiveMin ?? input.maxActiveMin;
}

/** Sides, breads and accompaniments go with a meal; they are never planned as a meal on their own. */
export function isCompanion(c: Pick<Candidate, "course">): boolean {
  return c.course === "side" || c.course === "bread" || c.course === "accompaniment";
}

/** The rules that hold for every dish on the table, main or companion: bans, low ratings, diet, avoids. */
export function acceptable(c: Candidate, people: readonly PersonTarget[]): boolean {
  if (c.banned) return false;
  if (c.rating !== null && c.rating <= 2) return false;
  if (!dietAllows(c, people)) return false;
  return people.every((p) => [...p.avoided].every((a) => !c.ingredients.has(a)));
}

/** Whether a recipe belongs in this meal type at all, before any personal filter. */
export function suitsSlot(c: Candidate, slot: Slot): boolean {
  if (isCompanion(c)) return false;
  // Shakes are opt-in: they appear only in the shake slot, and nothing else may use that slot.
  return slot === "shake" ? c.family === "shakes" : c.family !== "shakes" && c.mealSlots.includes(slot);
}

export function eligible(c: Candidate, slot: Slot, date: string, input: PlanInput): boolean {
  if (!suitsSlot(c, slot) || !acceptable(c, input.people)) return false;
  const limit = activeLimit(date, input);
  return limit === null || c.activeMin <= limit;
}
