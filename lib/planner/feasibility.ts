import { cuisineApplies, cuisineNames, fitsCuisines } from "./cuisine";
import { datesBetween } from "./dates";
import { dinnerChoice, dinnerPhrase, fitsDinner, hasDinnerChoice } from "./dinner-style";
import { planDiet } from "./diet";
import type { FeasibilityInput, FeasibilityResult, PersonReach, SlotFeasibility } from "./feasibility-types";
import { generatePlan } from "./generate";
import { eligible, isWeeknight, portionsFor, slotShares, suitsSlot, activeLimit } from "./rules";
import type { Candidate, PersonTarget, PlanInput, PlanWarning, Slot } from "./types";

/**
 * What the Review step shows before a plan is made: for each meal type how many recipes pass the choices so far, and
 * for each person whether their protein target can be reached on a typical day or only on a best day.
 *
 * Pure and read-only. It reuses the generator's own `eligible` and `portionsFor`, so the preview cannot disagree with what
 * the generator will actually allow. Healthy-focus choices are soft nudges in the generator and never remove a recipe,
 * so they are not filters here either; the only effect is that a typical day prefers low-sugar recipes when
 * enough of them exist.
 */

const SLOT_ORDER: readonly Slot[] = ["breakfast", "lunch", "dinner", "snack", "shake"];
const PLURAL: Record<Slot, string> = { breakfast: "breakfasts", lunch: "lunches", dinner: "dinners", snack: "snacks", shake: "shakes" };
/** A typical day counts as reaching the target at this share of it. */
const REACH_SHARE = 0.95;
/** Below this many recipes a meal type gets a note. */
const FEW_OPTIONS = 5;
/** Use the low-sugar subset for a typical day only when at least this many recipes pass. */
const MIN_LOW_SUGAR_POOL = 3;

const round1 = (n: number) => Math.round(n * 10) / 10;

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** "breakfast", "breakfast and snack", "breakfast, lunch and snack". */
const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/**
 * Says beforehand that the chosen cuisines or dinner choice cannot fill these days, and about how much is filled with
 * others. It runs the generator itself, so the figures follow the same rules as the plan. The plan's own seed differs,
 * hence "about".
 */
function shortfallNotes(input: PlanInput, candidates: readonly Candidate[], pool: ReadonlyMap<Slot, readonly Candidate[]>): string[] {
  const cuisines = input.cuisines ?? [];
  const dinner = hasDinnerChoice(input.dinner) && input.mealTypes.includes("dinner") ? input.dinner : undefined;
  if (!cuisines.length && !dinner) return [];
  const warnings: readonly PlanWarning[] = generatePlan(input, candidates).warnings;
  const notes: string[] = [];
  const other = warnings.find((w) => w.type === "other_cuisine");
  if (other) {
    const names = cuisineNames(cuisines);
    const none = input.mealTypes.filter((slot) => cuisineApplies(slot) && !pool.get(slot)?.some((c) => fitsCuisines(c, cuisines)));
    const why = none.length ? `No ${names} recipe fits for ${listed(none)}.` : `There are too few ${names} recipes that fit to fill these days.`;
    notes.push(`${why} About ${other.meals} of ${other.of} meals will come from other cuisines.`);
  }
  const misses = warnings.find((w) => w.type === "other_dinner");
  if (dinner && misses) {
    const what = dinnerPhrase(dinner);
    const none = !pool.get("dinner")?.some((c) => fitsDinner(c, dinner));
    const why = none ? `No dinner recipe that is ${what} fits your choices.` : `Too few dinner recipes that are ${what} fit to fill these days.`;
    notes.push(`${why} About ${misses.meals} of ${misses.of} dinners will be other dinners.`);
  }
  return notes;
}

export function computeFeasibility(input: FeasibilityInput, candidates: readonly Candidate[], people: readonly PersonTarget[]): FeasibilityResult {
  const dates = datesBetween(input.startDate, input.endDate);
  const mealTypes = SLOT_ORDER.filter((s) => input.mealTypes.includes(s));
  const planInput: PlanInput = {
    dates,
    mealTypes,
    people,
    cuisines: input.cuisines,
    dinner: dinnerChoice(input.dinnerStyles, input.proteinRichDinners),
    maxActiveMin: input.maxActiveMin,
    weekdayMaxActiveMin: input.weekdayMaxActiveMin,
    weekendMaxActiveMin: input.weekendMaxActiveMin,
    healthFocus: input.healthFocus,
    prepStyle: input.prepStyle,
    pinnedRecipes: input.pinned,
    locked: [],
    seed: 0,
  };
  // The strictest day decides what is always possible: a weekday and a weekend day may carry different limits.
  const first = dates[0] ?? input.startDate;
  const refDates = [dates.find(isWeeknight), dates.find((d) => !isWeeknight(d))].filter((d): d is string => d !== undefined);
  const strictness = (d: string) => activeLimit(d, planInput) ?? Number.POSITIVE_INFINITY;
  const refDate = refDates.sort((a, b) => strictness(a) - strictness(b))[0] ?? first;
  const withoutAvoids: PlanInput = { ...planInput, people: people.map((p) => ({ ...p, avoided: new Set<string>() })) };

  const pool = new Map<Slot, Candidate[]>();
  const slots: SlotFeasibility[] = [];
  const notes: string[] = [];
  for (const slot of mealTypes) {
    const passing = candidates.filter((c) => eligible(c, slot, refDate, planInput));
    pool.set(slot, passing);
    const proteins = passing.map((c) => c.perServing.protein_g);
    slots.push({
      slot,
      eligible: passing.length,
      total: candidates.filter((c) => suitsSlot(c, slot)).length,
      bestProteinG: round1(Math.max(0, ...proteins)),
      medianProteinG: round1(median(proteins)),
    });
    if (passing.length === 0) {
      notes.push(`No recipes pass for ${slot}.`);
    } else if (passing.length < FEW_OPTIONS) {
      const ignoringAvoids = candidates.filter((c) => eligible(c, slot, refDate, withoutAvoids)).length;
      const n = passing.length;
      notes.push(`Only ${n} ${n === 1 ? slot : PLURAL[slot]} ${n === 1 ? "passes" : "pass"} your ${ignoringAvoids > n ? "avoids" : "choices"}.`);
    }
  }

  const diet = planDiet(people);
  if (diet.size) {
    const names = { no_onion_garlic: "no onion or garlic", vegan: "vegan", dairy_free: "dairy-free" } as const;
    notes.push(`Only recipes that are ${[...diet].map((f) => names[f]).join(" and ")} are used.`);
  }

  notes.push(...shortfallNotes(planInput, candidates, pool));

  const shares = slotShares(mealTypes);
  const shakeCandidates = mealTypes.includes("shake") ? [] : candidates.filter((c) => eligible(c, "shake", refDate, planInput));
  const shakeShare = slotShares([...mealTypes, "shake"]).shake ?? 0;

  const reach: PersonReach[] = people.map((p) => {
    // The protein one serving at this person's portion gives for each recipe in a slot.
    const gramsFor = (c: Candidate, share: number) => (portionsFor(c, [p], share)[p.id] ?? 1) * c.perServing.protein_g;
    let typical = 0;
    let best = 0;
    for (const slot of mealTypes) {
      const share = shares[slot] ?? 0;
      const list = pool.get(slot) ?? [];
      if (list.length === 0) continue;
      const lowSugar = list.filter((c) => c.lowSugar);
      const typicalList = input.healthFocus.lowSugar && lowSugar.length >= MIN_LOW_SUGAR_POOL ? lowSugar : list;
      typical += median(typicalList.map((c) => gramsFor(c, share)));
      best += Math.max(...list.map((c) => gramsFor(c, share)));
    }
    const bestShake = shakeCandidates.length ? Math.max(...shakeCandidates.map((c) => gramsFor(c, shakeShare))) : 0;
    if (shakeCandidates.length && best < p.proteinTargetG && best + bestShake >= p.proteinTargetG) {
      const note = "Turning on a shake would close the gap.";
      if (!notes.includes(note)) notes.push(note);
    }
    const status: PersonReach["status"] = typical >= p.proteinTargetG * REACH_SHARE ? "reachable" : best >= p.proteinTargetG ? "tight" : "short";
    return { personId: Number(p.id), name: p.name, targetG: Math.round(p.proteinTargetG), typicalG: Math.round(typical), bestG: Math.round(best), status };
  });

  return { slots, people: reach, notes };
}
