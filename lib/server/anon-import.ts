import type { Db } from "../db/client";
import { requireHouseholdProfile, type HouseholdAccess } from "../auth/household-access";
import { planMatchesDraft, type AnonDraft } from "../plan/anon-draft";
import { setupCuisines } from "../planner/cuisine";
import { datesBetween } from "../planner/dates";
import { dinnerChoice } from "../planner/dinner-style";
import { eligibleForLeftover } from "../planner/leftovers";
import { generatePlan, portionsFor, slotShares } from "../planner/generate";
import { composeChanged } from "../planner/compose";
import { acceptable, suitsSlot } from "../planner/rules";
import type { Candidate, PersonTarget, PlanInput, PlannedSlot, Slot } from "../planner/types";
import { PlanSetupSchema } from "../schemas";
import { persistHouseholdPlan } from "./household-plans";
import { planRoutineRowsFor } from "./routine-state";

export type ImportDraftResult =
  | { ok: true; planId: number; changed: boolean; libraryChanged: boolean; gaps: number }
  | { ok: false; error: string };

/** Same rules as the swap action: a known, allowed recipe for that slot that the target does not avoid. */
function usableForSlot(c: Candidate | undefined, slot: Slot, target: PersonTarget): c is Candidate {
  if (!c || c.banned || (c.rating !== null && c.rating <= 2)) return false;
  return suitsSlot(c, slot) && acceptable(c, [target]);
}

/**
 * Applies the meals the person chose on the device (swaps and locks) on top of the rebuilt plan. Each chosen recipe is
 * checked against the household's own candidates and the same slot rules as a swap; anything that fails keeps the
 * server's meal. Portions are never taken from the draft: a swapped meal is sized like a swap, the rest stay as built.
 */
function applyDraftChoices(draft: AnonDraft, built: readonly PlannedSlot[], candidates: readonly Candidate[], input: PlanInput): PlannedSlot[] {
  const target = input.people[0]!;
  const mealTypes = input.mealTypes;
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const chosen = new Map(draft.slots.map((d) => [`${d.date}|${d.slot}`, d]));
  const shares = slotShares(mealTypes);
  const resolved = new Map<string, PlannedSlot>();
  const put = (slot: PlannedSlot, next: PlannedSlot) => { resolved.set(`${slot.date}|${slot.slot}`, next); return next; };
  const previousDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  // Dinners first, then lunches: a leftover lunch depends on the dinner it repeats, which may itself have been swapped.
  const order = [...built].sort((a, b) => Number(a.slot === "lunch") - Number(b.slot === "lunch"));
  order.forEach((slot) => {
    const pick = chosen.get(`${slot.date}|${slot.slot}`);
    if (!pick) { put(slot, slot); return; }
    if (pick.recipeSlug === slot.recipeSlug) { put(slot, { ...slot, locked: pick.locked }); return; }
    const candidate = byslug.get(pick.recipeSlug);
    // A leftover is eaten again, not cooked, so it need not suit the slot: it only has to repeat, as they stand in the
    // final plan, last night's dinner (lunch) or the same meal the day before (a batch run), and respect dislikes and bans.
    const yesterday = previousDay(slot.date);
    const dinner = slot.slot === "lunch" ? resolved.get(`${yesterday}|dinner`) : undefined;
    const source = pick.isLeftover ? [dinner, resolved.get(`${yesterday}|${slot.slot}`)].find((from) => from?.recipeSlug === candidate?.slug) : undefined;
    if (source && candidate && eligibleForLeftover(candidate, [target])) {
      put(slot, {
        ...slot, recipeSlug: candidate.slug, locked: pick.locked, isLeftover: true, servings: portionsFor(candidate, [target], shares[slot.slot] ?? 0.25),
        reasons: [source === dinner ? "leftover from last night, no cooking" : "reheated from the last cook, no cooking"],
      });
      return;
    }
    if (!usableForSlot(candidate, slot.slot, target)) { put(slot, slot); return; }
    put(slot, {
      ...slot, recipeSlug: candidate.slug, locked: pick.locked, isLeftover: false,
      servings: portionsFor(candidate, [target], shares[slot.slot] ?? 0.25), reasons: ["chosen by you before signing up"],
    });
  });
  // Swaps may have taken away what a meal was reheating; such a meal is now cooked.
  const merged = built.map((slot) => {
    const meal = resolved.get(`${slot.date}|${slot.slot}`) ?? slot;
    if (!meal.isLeftover) return meal;
    const yesterday = previousDay(meal.date);
    const sources = [meal.slot === "lunch" ? resolved.get(`${yesterday}|dinner`) : undefined, resolved.get(`${yesterday}|${meal.slot}`)];
    return sources.some((from) => from?.recipeSlug === meal.recipeSlug) ? meal : { ...meal, isLeftover: false };
  });
  // Meals whose recipe changed need their own sides and portions; the rest keep what the server built.
  const changed = merged.filter((meal, i) => meal.recipeSlug !== built[i]!.recipeSlug);
  return composeChanged(merged, changed, input, candidates);
}

/**
 * Rebuilds the plan on the server from the draft's seed and setup, then applies the validated meal choices. The draft's
 * portions are never saved; the final plan is compared with the draft so the caller can say the plan changed. The caller supplies the
 * household's own candidates and target, so server-side feedback and profile apply.
 */
export async function importDraftPlan(args: {
  db: Db;
  access: HouseholdAccess;
  draft: AnonDraft;
  candidates: readonly Candidate[];
  target: PersonTarget;
  recipeIds: ReadonlyMap<string, number>;
  libraryVersion: string;
  now: Date;
}): Promise<ImportDraftResult> {
  const { draft, access, target } = args;
  const v = draft.setup;
  const personId = requireHouseholdProfile(access);
  const check = PlanSetupSchema.safeParse({
    person_ids: [String(personId)], start_date: v.startDate, end_date: v.endDate, meal_types: v.mealTypes,
    max_active_min: v.maxActiveMin ?? undefined, pinned_recipes: v.pinned,
    shopping_day: v.shoppingDay ?? null, prep_day: v.prepDay ?? null,
  });
  if (!check.success) return { ok: false, error: check.error.issues[0]?.message ?? "Check the dates" };

  const cuisines = setupCuisines(v.cuisines, v.cuisineBalance);
  const dinner = dinnerChoice(v.dinnerStyles, v.proteinRichDinners);
  const input: PlanInput = {
    dates: datesBetween(v.startDate, v.endDate), mealTypes: v.mealTypes as Slot[], people: [target],
    cuisines, dinner, maxActiveMin: v.maxActiveMin, weekdayMaxActiveMin: v.weekdayMaxActiveMin,
    weekendMaxActiveMin: v.weekendMaxActiveMin, healthFocus: v.healthFocus, prepStyle: v.prepStyle,
    pinnedRecipes: v.pinned, sameBreakfast: v.sameBreakfast, locked: [], seed: draft.seed,
  };
  const plan = generatePlan(input, args.candidates);
  if (plan.slots.length === 0) return { ok: false, error: "No recipes match these choices. Remove an avoided ingredient or relax the time limit." };

  const slots = applyDraftChoices(draft, plan.slots, args.candidates, input);
  const libraryChanged = draft.libraryVersion !== args.libraryVersion;
  const changed = !planMatchesDraft(draft, slots, target.id);
  const routines = await planRoutineRowsFor(args.db, [personId], v.startDate, v.endDate, 0);
  const planId = await persistHouseholdPlan(args.db, access, {
    setup: {
      personIds: [personId], startDate: v.startDate, endDate: v.endDate, mealTypes: v.mealTypes, cuisines,
      dinnerStyles: [...dinner.styles], proteinRichDinners: dinner.proteinRich,
      maxActiveMin: v.maxActiveMin, healthFocus: v.healthFocus, prepStyle: v.prepStyle,
      weekdayMaxActiveMin: v.weekdayMaxActiveMin ?? null, weekendMaxActiveMin: v.weekendMaxActiveMin ?? null,
      shoppingDay: v.shoppingDay ?? null, prepDay: v.prepDay ?? null, pinnedRecipes: v.pinned, sameBreakfast: v.sameBreakfast, createdAt: args.now.toISOString(),
    },
    seed: draft.seed, slots, routines, recipeIds: args.recipeIds, warnings: plan.warnings,
  });
  return { ok: true, planId, changed, libraryChanged, gaps: plan.warnings.filter((w) => w.type === "protein_gap").length };
}
