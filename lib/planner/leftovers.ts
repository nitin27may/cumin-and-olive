import { addDays } from "./dates";
import { dietAllows } from "./diet";
import type { Candidate, PersonTarget } from "./types";

/** A meal as the leftover rules see it; plan views, device drafts and generated plans all fit. */
export interface LeftoverMeal {
  date: string;
  slot: string;
  recipeSlug: string;
  locked: boolean;
  isLeftover?: boolean;
}

export interface LeftoverChange {
  date: string;
  slot: string;
  recipeSlug: string;
  isLeftover: boolean;
}

/** Leftovers are not cooked, so only bans, dislikes and diet switches apply to them. */
export function eligibleForLeftover(c: Candidate, people: readonly PersonTarget[]): boolean {
  if (c.banned || !dietAllows(c, people)) return false;
  return people.every((p) => [...p.avoided].every((a) => !c.ingredients.has(a)));
}

/**
 * The other meals that have to change when one meal gets a new recipe: those that were eating what it cooked. They move
 * to the new recipe when it keeps and they are not locked; otherwise they keep the old one and are cooked fresh.
 * With no new recipe (the meal is being skipped) they are all cooked fresh.
 * `meals` is the plan as it was before the swap.
 */
export function leftoverChanges(
  meals: readonly LeftoverMeal[], swapped: { date: string; slot: string }, next: Candidate | null, people: readonly PersonTarget[],
): LeftoverChange[] {
  const at = (date: string, slot: string) => meals.find((m) => m.date === date && m.slot === slot);
  const old = at(swapped.date, swapped.slot)?.recipeSlug;
  if (old === undefined || old === next?.slug) return [];
  const usable = !!next && eligibleForLeftover(next, people);
  const changes: LeftoverChange[] = [];
  const reheats = (m: LeftoverMeal | undefined): m is LeftoverMeal => !!m?.isLeftover && m.recipeSlug === old;
  const follow = (m: LeftoverMeal) => changes.push({ date: m.date, slot: m.slot, recipeSlug: next!.slug, isLeftover: true });
  const cookFresh = (m: LeftoverMeal) => changes.push({ date: m.date, slot: m.slot, recipeSlug: m.recipeSlug, isLeftover: false });

  // Leftovers style: tonight's dinner is tomorrow's lunch.
  const lunch = swapped.slot === "dinner" ? at(addDays(swapped.date, 1), "lunch") : undefined;
  if (reheats(lunch)) {
    if (!lunch.locked && usable && next!.fridgeDays >= 2) follow(lunch);
    else cookFresh(lunch);
  }

  // Batch style: the same meal on the following days.
  for (let date = addDays(swapped.date, 1); ; date = addDays(date, 1)) {
    const meal = at(date, swapped.slot);
    if (!reheats(meal)) break;
    if (meal.locked || !usable || !next!.batchFriendly) {
      // The first meal that keeps the old recipe is where it gets cooked; any after it stay reheats of that cook.
      cookFresh(meal);
      break;
    }
    follow(meal);
  }
  return changes;
}
