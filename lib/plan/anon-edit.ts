import { datesBetween } from "../planner/dates";
import { dietAllows } from "../planner/diet";
import { leftoverChanges } from "../planner/leftovers";
import { swapReason } from "../planner/swap-reason";
import { generatePlan, outcomeWarnings, summariseDays, suggestSwaps } from "../planner/generate";
import { composeChanged } from "../planner/compose";
import { sideAdditions, sideAlternatives, sideChanges } from "../planner/sides";
import type { Candidate, DayPersonSummary, GeneratedPlan, PlanInput, PlannedSlot, Slot } from "../planner/types";
import {
  ANON_PERSON_ID, anonProfileToTarget, buildAnonDraft, draftToPlannedSlots, portionKey, AnonDraftSchema, draftSides,
  type AnonDraft, type AnonProfile,
} from "./anon-draft";
import { planInputFor } from "./anon-generate";
import type { AnonLibrary } from "./anon-library";
import { warningSentences, type PlanNote } from "./warnings";

/**
 * Edits to a draft that stay on the device: swap, lock, portions, regenerate, add a shake. Pure functions from a draft to
 * a new draft, using only the library payload. Nothing here touches storage or the network.
 */

export interface DraftSwapOption {
  slug: string;
  name: string;
  proteinG: number;
  kcal: number;
  activeMin: number;
  reason: string;
}

export type DraftEdit = { ok: true; draft: AnonDraft } | { ok: false; error: string };

const bySlug = (library: AnonLibrary) => new Map(library.candidates.map((c) => [c.slug, c]));

/** The planner's input for a draft, with its locked meals pinned in place. */
export function draftPlanInput(draft: AnonDraft, profile: AnonProfile): PlanInput {
  const base = planInputFor(draft.setup, profile, draft.seed);
  return {
    ...base,
    locked: draftToPlannedSlots(draft).filter((s) => s.locked)
      .map((s) => ({ date: s.date, slot: s.slot, recipeSlug: s.recipeSlug, servings: s.servings, sides: s.sides })),
  };
}

/** What the plan screen shows: the meals and each day's protein against the target. */
export function draftDays(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary): { slots: PlannedSlot[]; days: DayPersonSummary[] } {
  const slots = draftToPlannedSlots(draft);
  const input = draftPlanInput(draft, profile);
  return { slots, days: summariseDays(slots, input.people, bySlug(library), input.dates, input.mealTypes) };
}

/** Says on the plan how much of it could not follow the cuisine or dinner choices, as a saved plan does. */
export function draftChoiceNotes(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary): PlanNote[] {
  const { slots, days } = draftDays(draft, profile, library);
  const found = outcomeWarnings(slots, days, draftPlanInput(draft, profile), bySlug(library)).filter((w) => w.type === "other_cuisine" || w.type === "other_dinner");
  return warningSentences(found, [], String, String);
}

export function draftSwapOptions(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, ref: { date: string; slot: string }): DraftSwapOption[] {
  const input = draftPlanInput(draft, profile);
  const { slots, days } = draftDays(draft, profile, library);
  const plan: GeneratedPlan = { slots, days, warnings: [] };
  const current = slots.find((s) => s.date === ref.date && s.slot === ref.slot);
  const currentProtein = current ? bySlug(library).get(current.recipeSlug)?.perServing.protein_g : undefined;
  return suggestSwaps(plan, { date: ref.date, slot: ref.slot as Slot }, input, library.candidates, 3).map((c) => ({
    slug: c.slug, name: c.name, proteinG: Math.round(c.perServing.protein_g * 10) / 10, kcal: Math.round(c.perServing.kcal),
    activeMin: c.activeMin, reason: swapReason(c, currentProtein, input.people),
  }));
}

function replaceSlot(draft: AnonDraft, ref: { date: string; slot: string }, change: (s: AnonDraft["slots"][number]) => AnonDraft["slots"][number]): AnonDraft["slots"] | null {
  let found = false;
  const slots = draft.slots.map((s) => {
    if (s.date !== ref.date || s.slot !== ref.slot) return s;
    found = true;
    return change(s);
  });
  return found ? slots : null;
}

export function swapDraftSlot(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, ref: { date: string; slot: string }, recipeSlug: string): DraftEdit {
  const candidate: Candidate | undefined = bySlug(library).get(recipeSlug);
  if (!candidate) return { ok: false, error: "Could not swap that meal" };
  const target = anonProfileToTarget(profile);
  if (!dietAllows(candidate, [target])) return { ok: false, error: "That recipe does not fit your diet switches." };
  const swapped = replaceSlot(draft, ref, (s) => ({ date: s.date, slot: s.slot, recipeSlug, locked: s.locked, ...(s.sides ? { sides: s.sides } : {}) }));
  if (!swapped) return { ok: false, error: "Meal not found in this plan." };
  const changes = leftoverChanges(draft.slots, ref, candidate, [target]);
  const slots = swapped.map((s) => {
    const change = changes.find((c) => c.date === s.date && c.slot === s.slot);
    return change
      ? { date: s.date, slot: s.slot, recipeSlug: change.recipeSlug, locked: s.locked, ...(change.isLeftover ? { isLeftover: true } : {}), ...(s.sides ? { sides: s.sides } : {}) }
      : s;
  });
  // The swapped meal and any meal that moved to the new recipe are sized and given sides afresh.
  const resized = [ref, ...changes.filter((c) => c.recipeSlug === recipeSlug)];
  const next = { ...draft, slots };
  const composed = composeChanged(draftToPlannedSlots(next), resized, draftPlanInput(next, profile), library.candidates);
  const portions = { ...draft.portions };
  const sized = slots.map((s) => {
    if (!resized.some((r) => r.date === s.date && r.slot === s.slot)) return s;
    const meal = composed.find((c) => c.date === s.date && c.slot === s.slot)!;
    portions[portionKey(s.date, s.slot)] = clampQuarter(meal.servings[ANON_PERSON_ID] ?? 1);
    const { sides: _old, ...rest } = s;
    void _old;
    return { ...rest, ...draftSides(meal.sides) };
  });
  return { ok: true, draft: AnonDraftSchema.parse({ ...draft, slots: sized, portions }) };
}

/** Without a `side`, what may be added to a one-dish dinner that has none. */
export function draftSideOptions(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, ref: { date: string; slot: string }, side: string | null): Omit<DraftSwapOption, "reason">[] {
  const meal = draftToPlannedSlots(draft).find((s) => s.date === ref.date && s.slot === ref.slot);
  if (!meal) return [];
  const rules = draftPlanInput(draft, profile);
  const options = side === null ? sideAdditions(meal, rules, library.candidates) : sideAlternatives(meal, side, rules, library.candidates);
  return options.map((c) => ({
    slug: c.slug, name: c.name, proteinG: Math.round(c.perServing.protein_g * 10) / 10, kcal: Math.round(c.perServing.kcal), activeMin: c.activeMin,
  }));
}

/** Replaces one side of a meal, removes it (`next` is null) or adds one (`side` is null). Meals reheating this one change with it. */
export function changeDraftSide(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, ref: { date: string; slot: string }, side: string | null, next: string | null): DraftEdit {
  const meals = draftToPlannedSlots(draft);
  const meal = meals.find((s) => s.date === ref.date && s.slot === ref.slot);
  if (!meal || (side !== null && !meal.sides?.some((x) => x.recipeSlug === side))) return { ok: false, error: "That side is not on this meal any more." };
  if (meal.locked) return { ok: false, error: "Unlock this meal to change its sides." };
  const rules = draftPlanInput(draft, profile);
  const to = next === null ? null
    : (side === null ? sideAdditions(meal, rules, library.candidates) : sideAlternatives(meal, side, rules, library.candidates)).find((c) => c.slug === next);
  if (to === undefined || (side === null && to === null)) return { ok: false, error: "That side does not fit this meal's time limit or your diet switches." };
  const changes = sideChanges(meals, ref, side, to, library.candidates);
  const slots = draft.slots.map((s) => {
    const change = changes.find((c) => c.date === s.date && c.slot === s.slot);
    if (!change) return s;
    const { sides: _old, ...rest } = s;
    void _old;
    return { ...rest, ...draftSides(change.sides) };
  });
  return { ok: true, draft: AnonDraftSchema.parse({ ...draft, slots }) };
}

export function toggleDraftLock(draft: AnonDraft, ref: { date: string; slot: string }, locked: boolean): DraftEdit {
  const slots = replaceSlot(draft, ref, (s) => ({ ...s, locked }));
  if (!slots) return { ok: false, error: "Meal not found in this plan." };
  return { ok: true, draft: AnonDraftSchema.parse({ ...draft, slots }) };
}

export function setDraftPortion(draft: AnonDraft, ref: { date: string; slot: string }, servings: number): DraftEdit {
  if (!Number.isFinite(servings) || !(servings >= 0.25 && servings <= 4)) return { ok: false, error: "Servings must be between 0.25 and 4" };
  if (!draft.slots.some((s) => s.date === ref.date && s.slot === ref.slot)) return { ok: false, error: "Meal not found in this plan." };
  const portions = { ...draft.portions, [portionKey(ref.date, ref.slot)]: clampQuarter(servings) };
  return { ok: true, draft: AnonDraftSchema.parse({ ...draft, portions }) };
}

/** A new draft from a new seed. Locked meals are kept. */
export function regenerateDraft(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, seed: number, now: Date, mealTypes?: readonly Slot[]): DraftEdit {
  const setup = mealTypes ? { ...draft.setup, mealTypes: [...mealTypes] } : draft.setup;
  const next = { ...draft, setup, seed };
  const input = draftPlanInput(next, profile);
  const plan = generatePlan({ ...input, dates: datesBetween(setup.startDate, setup.endDate) }, library.candidates);
  if (plan.slots.length === 0) return { ok: false, error: "No recipes match these choices. Remove an avoided ingredient, turn off a diet switch or relax the time limit." };
  return { ok: true, draft: buildAnonDraft({ setup, seed, plan, libraryVersion: draft.libraryVersion, now, profileRef: draft.profileRef }) };
}

export function enableDraftShake(draft: AnonDraft, profile: AnonProfile, library: AnonLibrary, seed: number, now: Date): DraftEdit {
  if (draft.setup.mealTypes.includes("shake")) return { ok: true, draft };
  return regenerateDraft(draft, profile, library, seed, now, [...(draft.setup.mealTypes as Slot[]), "shake"]);
}

const clampQuarter = (n: number) => Math.min(4, Math.max(0.25, Math.round(n * 4) / 4));
