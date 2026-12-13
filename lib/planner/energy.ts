import type { PersonTarget, Slot } from "./types";

/** A day of planned food should reach at least this share of the person's energy target. */
export const ENERGY_FLOOR_SHARE = 0.9;
/** Used only when a person has no calorie target and too little profile data to estimate one. */
export const REFERENCE_KCAL = 2000;

/** Share of a day's energy and protein each meal carries. */
export const SLOT_WEIGHT: Record<Slot, number> = { breakfast: 0.25, lunch: 0.3, dinner: 0.3, snack: 0.15, shake: 0.15 };

const ACTIVITY_FACTOR = { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725 } as const;

export interface EnergyProfile {
  sex: "male" | "female" | "other";
  birthDate: string;
  heightCm: number;
  weightKg: number;
  activityLevel: keyof typeof ACTIVITY_FACTOR;
}

/**
 * Estimated daily energy need: the Mifflin-St Jeor resting equation (Am J Clin Nutr 1990;51:241-7) times the usual
 * activity factors. An estimate, used only when the person has not chosen a calorie target. "other" takes the midpoint
 * of the two sex constants.
 */
export function estimateKcal(p: EnergyProfile, onDate: string): number {
  const born = new Date(`${p.birthDate}T00:00:00Z`);
  const on = new Date(`${onDate}T00:00:00Z`);
  const beforeBirthday = on.getUTCMonth() < born.getUTCMonth() || (on.getUTCMonth() === born.getUTCMonth() && on.getUTCDate() < born.getUTCDate());
  const age = on.getUTCFullYear() - born.getUTCFullYear() - (beforeBirthday ? 1 : 0);
  const constant = p.sex === "male" ? 5 : p.sex === "female" ? -161 : -78;
  const resting = 10 * p.weightKg + 6.25 * p.heightCm - 5 * age + constant;
  return Math.round((resting * ACTIVITY_FACTOR[p.activityLevel]) / 10) * 10;
}

/** The person's own calorie target, else the estimate from their profile, else the reference value. */
export function dailyKcalOf(p: Pick<PersonTarget, "kcalTarget" | "estimatedKcal">): number {
  return p.kcalTarget ?? p.estimatedKcal ?? REFERENCE_KCAL;
}

/**
 * How much of a day the chosen meals stand for. Breakfast, lunch and dinner together are a full day; fewer meals are
 * only responsible for their own share of it.
 */
export function dayCoverage(mealTypes: readonly Slot[]): number {
  if ((["breakfast", "lunch", "dinner"] as const).every((s) => mealTypes.includes(s))) return 1;
  return Math.min(1, mealTypes.filter((s) => s !== "shake").reduce((sum, s) => sum + SLOT_WEIGHT[s], 0));
}

/** The meal types still cooked on a date: a skipped meal or a meal out is energy eaten elsewhere. */
export function cookedMealTypes(mealTypes: readonly Slot[], date: string, skipped: readonly { date: string; slot: Slot }[] = []): Slot[] {
  return mealTypes.filter((slot) => !skipped.some((x) => x.date === date && x.slot === slot));
}
