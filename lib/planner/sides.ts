import { addDays } from "./dates";
import { isCompleteDinner } from "./dinner-style";
import { companionRole, cuisineFits, minutesFor, plateFor, STAPLE_MINUTES } from "./compose";
import { acceptable, activeLimit, clampServings, isCompanion } from "./rules";
import type { Candidate, PlanInput, PlannedSide, Slot } from "./types";

/**
 * Changing one side of a meal by hand: what may replace it, and which meals change with it. The same rules as when the
 * planner chose it: same role on the plate, a cuisine that goes with the main, diet switches, avoids, bans and the day's
 * time limit. Everything else in the plan stays as it is. A one-dish dinner, which the planner leaves on its own, may
 * also be given a side here.
 */

export interface SideMeal {
  date: string;
  slot: string;
  recipeSlug: string;
  locked: boolean;
  isLeftover?: boolean;
  sides?: readonly PlannedSide[];
  /** The main's portions, which say who eats a side added by hand. */
  servings?: Record<string, number>;
}

export type SideRules = Pick<PlanInput, "people" | "maxActiveMin" | "weekdayMaxActiveMin" | "weekendMaxActiveMin" | "dinner">;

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

  return byPreference(candidates.filter((c) => isCompanion(c) && !onPlate.has(c.slug) && companionRole(c) === role && c.mealSlots.includes(slot)
    && cuisineFits(main, c, role, slot) && acceptable(c, rules.people)
    && minutesFor(c, role, slot) <= free && (limit === null || c.activeMin <= limit)), rules);
}

/** Favourites, then liked ingredients, then the quickest. */
function byPreference(options: Candidate[], rules: SideRules): Candidate[] {
  const liked = (c: Candidate) => rules.people.reduce((sum, p) => sum + [...p.liked].filter((i) => c.ingredients.has(i)).length, 0);
  return options.sort((a, b) => Number(b.favourite) - Number(a.favourite) || liked(b) - liked(a) || a.activeMin - b.activeMin || a.name.localeCompare(b.name));
}

/**
 * What may be added by hand to a one-dish dinner that has no side: any rice, bread, side or accompaniment that goes with
 * it and fits the diet switches, avoids, bans and time limit. A quick one is allowed even when the dish takes the whole
 * limit.
 */
export function sideAdditions(meal: SideMeal, rules: SideRules, candidates: readonly Candidate[]): Candidate[] {
  const main = candidates.find((c) => c.slug === meal.recipeSlug);
  const slot = meal.slot as Slot;
  if (!main || meal.sides?.length || !isCompleteDinner(main, slot, rules.dinner)) return [];
  const limit = activeLimit(meal.date, rules);
  const free = limit === null ? Number.POSITIVE_INFINITY : Math.max(limit - (meal.isLeftover ? 0 : main.activeMin), STAPLE_MINUTES);
  return byPreference(candidates.filter((c) => isCompanion(c) && c.mealSlots.includes(slot)
    && cuisineFits(main, c, companionRole(c), slot) && acceptable(c, rules.people)
    && c.activeMin <= free && (limit === null || c.activeMin <= limit)), rules);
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
 * The new sides of every meal that changes when `from` is replaced by `to`, removed (`to` is null) or added (`from` is
 * null): the meal itself and the meals reheating it that were served the same, or, for an addition, have no side.
 */
export function sideChanges(
  meals: readonly SideMeal[], ref: { date: string; slot: string }, from: string | null, to: Candidate | null, candidates: readonly Candidate[],
): SideChange[] {
  const meal = meals.find((m) => m.date === ref.date && m.slot === ref.slot);
  if (!meal) return [];
  if (from === null) {
    if (!to || meal.sides?.length) return [];
    return [meal, ...reheatsOf(meals, meal)].filter((target) => !target.sides?.length).map((target) => {
      // Each person eating the meal gets one serving.
      const servings = Object.fromEntries(Object.entries(target.servings ?? {}).filter(([, n]) => n > 0).map(([id]) => [id, 1]));
      return { date: target.date, slot: target.slot, sides: [{ recipeSlug: to.slug, servings }] };
    });
  }
  const old = candidates.find((c) => c.slug === from);
  if (!meal.sides?.some((side) => side.recipeSlug === from)) return [];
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
