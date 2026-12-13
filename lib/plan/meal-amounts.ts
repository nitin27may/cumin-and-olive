import type { ServingUnit } from "../schemas";

/** A gap smaller than this is rounding, not a day worth pointing out. Matches the planner's own reporting. */
const LOW_ENERGY_KCAL = 25;

/** One dish as a screen holds it: protein and energy per recipe serving, and the servings each person eats. */
export interface DishAmounts {
  proteinG: number;
  kcal: number;
  servings: Record<string, number>;
}

export interface SideView extends DishAmounts {
  slug: string;
  name: string;
  servingG: number;
  unit: ServingUnit | null;
}

/** What one person eats at a meal: their portion of the main and of each side. */
export function plateTotals(meal: DishAmounts & { sides?: readonly DishAmounts[] }, personId: number): { proteinG: number; kcal: number } {
  let proteinG = 0;
  let kcal = 0;
  for (const dish of [meal, ...(meal.sides ?? [])]) {
    const servings = dish.servings[String(personId)] ?? 0;
    proteinG += dish.proteinG * servings;
    kcal += dish.kcal * servings;
  }
  return { proteinG, kcal };
}

/**
 * Protein on the plate and hands-on time, in one line for a week view cell. People who eat different amounts are shown
 * as a range. A leftover is not cooked, so it has no time.
 */
export function cellNumbers(meal: DishAmounts & { sides?: readonly DishAmounts[]; activeMin: number; leftover: boolean }, people: readonly { id: number }[]): string {
  const grams = people.filter((p) => (meal.servings[String(p.id)] ?? 0) > 0).map((p) => Math.round(plateTotals(meal, p.id).proteinG));
  const parts: string[] = [];
  if (grams.length) {
    const low = Math.min(...grams);
    const high = Math.max(...grams);
    parts.push(`${low === high ? low : `${low} to ${high}`} g protein${grams.length > 1 ? " each" : ""}`);
  }
  if (!meal.leftover) parts.push(`${meal.activeMin} min hands-on`);
  return parts.join(" · ");
}

/** How far a day is under its energy floor, or 0 when it is not meaningfully short or nothing is known. */
export function energyShortKcal(day: { kcal: number; energyFloorKcal?: number } | undefined): number {
  const gap = day?.energyFloorKcal === undefined ? 0 : day.energyFloorKcal - day.kcal;
  return gap >= LOW_ENERGY_KCAL ? Math.round(gap) : 0;
}

export function sideViews(
  sides: readonly { recipeSlug: string; servings: Record<string, number> }[] | undefined,
  recipe: (slug: string) => { name: string; perServing: { protein_g: number; kcal: number } } | undefined,
  serving: (slug: string) => { servingG: number; unit: ServingUnit | null },
): SideView[] {
  // By name, so a plan reads the same whether it was drafted on the device or read back from the database.
  return (sides ?? []).map((side) => {
    const c = recipe(side.recipeSlug);
    return {
      slug: side.recipeSlug, name: c?.name ?? side.recipeSlug, proteinG: c?.perServing.protein_g ?? 0,
      kcal: c?.perServing.kcal ?? 0, servings: side.servings, ...serving(side.recipeSlug),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** What a day with meals skipped or eaten out says in place of a verdict on its totals. */
export const notCounted = (meals: number): string => `${meals} ${meals === 1 ? "meal" : "meals"} not counted`;
