import { addDays } from "./dates";
import { companionRole, cuisineFits, minutesFor, plateFor, STAPLE_MINUTES } from "./compose";
import { acceptable, activeLimit, clampServings, isCompanion } from "./rules";
import type { Candidate, PlanInput, PlannedSide, Slot } from "./types";

/**
 * Changing one side of a meal by hand: what may replace it, and which meals change with it. The same rules as when the
 * planner chose it: same role on the plate, a cuisine that goes with the main, diet switches, avoids, bans and the day's
 * time limit. Everything else in the plan stays as it is.
 */

export interface SideMeal {
  date: string;
  slot: string;
  recipeSlug: string;
  locked: boolean;
  isLeftover?: boolean;
  sides?: readonly PlannedSide[];
}

export type SideRules = Pick<PlanInput, "people" | "maxActiveMin" | "weekdayMaxActiveMin" | "weekendMaxActiveMin">;

/** The sides that may take the place of `from` on this meal, favourites and quick ones first. */
export function sideAlternatives(meal: SideMeal, from: string, rules: SideRules, candidates: readonly Candidate[]): Candidate[] {
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const main = byslug.get(meal.recipeSlug);
  const current = byslug.get(from);
  if (!main || !current || !meal.sides?.some((side) => side.recipeSlug === from)) return [];
  const slot = meal.slot as Slot;
  const role = companionRole(current);
  const onPlate = new Set([meal.recipeSlug, ...meal.sides.map((side) => side.recipeSlug)]);

  const limit = activeLimit(meal.date, rules);
  // A reheated meal takes no time of its own, so only the new dish has to fit.
  const used = meal.isLeftover ? 0 : meal.sides.reduce((sum, side) => {
    const other = side.recipeSlug === from ? undefined : byslug.get(side.recipeSlug);
    return other ? sum + minutesFor(other, companionRole(other), slot) : sum;
  }, main.activeMin);
  let free = limit === null ? Number.POSITIVE_INFINITY : limit - used;
  // A plate that cannot go without rice or bread may run over by a quick one, as when the plan was made.
  if (role === "starch" && plateFor(main, slot).required.includes("starch")) free = Math.max(free, STAPLE_MINUTES);

  const liked = (c: Candidate) => rules.people.reduce((sum, p) => sum + [...p.liked].filter((i) => c.ingredients.has(i)).length, 0);
  return candidates
    .filter((c) => isCompanion(c) && !onPlate.has(c.slug) && companionRole(c) === role && c.mealSlots.includes(slot)
      && cuisineFits(main, c, role, slot) && acceptable(c, rules.people)
      && minutesFor(c, role, slot) <= free && (limit === null || c.activeMin <= limit))
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || liked(b) - liked(a) || a.activeMin - b.activeMin || a.name.localeCompare(b.name));
}

/** The meals eating what this one cooked, unless they are locked. */
function reheatsOf(meals: readonly SideMeal[], meal: SideMeal): SideMeal[] {
  const at = (date: string, slot: string) => meals.find((m) => m.date === date && m.slot === slot);
  const reheats = (m: SideMeal | undefined): m is SideMeal => !!m?.isLeftover && m.recipeSlug === meal.recipeSlug;
  const found: SideMeal[] = [];
  const lunch = meal.slot === "dinner" ? at(addDays(meal.date, 1), "lunch") : undefined;
  if (reheats(lunch)) found.push(lunch);
  for (let date = addDays(meal.date, 1); ; date = addDays(date, 1)) {
    const next = at(date, meal.slot);
    if (!reheats(next)) break;
    found.push(next);
  }
  return found.filter((m) => !m.locked);
}

/** Each person keeps about the same energy from the new side as they had from the old one. */
function swapPortions(servings: PlannedSide["servings"], from: Candidate, to: Candidate): PlannedSide["servings"] {
  const ratio = to.perServing.kcal > 0 ? from.perServing.kcal / to.perServing.kcal : 1;
  return Object.fromEntries(Object.entries(servings).map(([id, n]) => [id, clampServings(n * ratio)]));
}

export interface SideChange {
  date: string;
  slot: string;
  sides: PlannedSide[];
}

/**
 * The new sides of every meal that changes when `from` is replaced by `to`, or removed (`to` is null): the meal itself
 * and the meals reheating it that were served the same side.
 */
export function sideChanges(
  meals: readonly SideMeal[], ref: { date: string; slot: string }, from: string, to: Candidate | null, candidates: readonly Candidate[],
): SideChange[] {
  const meal = meals.find((m) => m.date === ref.date && m.slot === ref.slot);
  const old = candidates.find((c) => c.slug === from);
  if (!meal || !meal.sides?.some((side) => side.recipeSlug === from)) return [];
  return [meal, ...reheatsOf(meals, meal)].flatMap((target) => {
    const sides = target.sides ?? [];
    if (!sides.some((side) => side.recipeSlug === from)) return [];
    const present = !!to && sides.some((side) => side.recipeSlug === to.slug);
    const next = sides.flatMap((side) => {
      if (side.recipeSlug !== from) return [side];
      if (!to || present) return [];
      return [{ recipeSlug: to.slug, servings: old ? swapPortions(side.servings, old, to) : side.servings }];
    });
    return [{ date: target.date, slot: target.slot, sides: next }];
  });
}
