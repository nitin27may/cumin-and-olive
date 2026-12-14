import { companionMinutes, composeMeals, mealKey } from "./compose";
import { choiceOf, cuisineApplies, fitsCuisines, type CuisineChoice } from "./cuisine";
import { fitsDinner, hasDinnerChoice } from "./dinner-style";
import { cookedMealTypes, dailyKcalOf, dayCoverage, ENERGY_FLOOR_SHARE } from "./energy";
import { dietAllows } from "./diet";
import { eligibleForLeftover } from "./leftovers";
import { mulberry32 } from "./random";
import { activeLimit, eligible, portionsFor, slotShares } from "./rules";
import { SLOT_ORDER } from "./slot-order";
import { varietyPenalty, type Served } from "./variety";
import type { Candidate, DayPersonSummary, GeneratedPlan, PersonTarget, PlanInput, PlannedSlot, PlanWarning, Slot } from "./types";

export { mulberry32 } from "./random";
export { clampServings, eligible, isWeeknight, portionsFor, roundToQuarter, slotShares, weekday } from "./rules";

const NO_REPEAT_DAYS = 3;
const MAX_USES_PER_PLAN = 2;
const MIN_GAP_TO_REPORT_G = 5;
const MIN_GAP_TO_REPORT_KCAL = 25;
const MAX_BATCH_RUN = 3;
const NO_ROOM_PENALTY = 6;

interface Ctx {
  input: PlanInput;
  byslug: Map<string, Candidate>;
  rng: () => number;
  used: Map<string, number>;
  lastUsedDay: Map<string, number>;
  /** Meals planned so far from each chosen cuisine. */
  byCuisine: Map<CuisineChoice, number>;
  served: Served[];
}

function score(c: Candidate, slot: Slot, dayIdx: number, sameDayAnchors: Set<string>, lunchAnchors: readonly string[], share: number, ctx: Ctx): { value: number; reasons: string[] } {
  const reasons: string[] = [];
  let v = 0;

  let likedHits = 0;
  for (const p of ctx.input.people) {
    for (const l of p.liked) {
      if (c.anchors.includes(l)) {
        v += 3;
        likedHits++;
      } else if (c.ingredients.has(l)) {
        v += 1;
        likedHits++;
      }
    }
  }
  if (likedHits) reasons.push("uses an ingredient you like");

  if (c.favourite) {
    v += 2;
    reasons.push("a favourite");
  }
  if (c.rating !== null && c.rating >= 4) v += 2;
  if (c.tested) v += 1;

  // Protein fit against the group's average share of the day.
  const avgTarget = ctx.input.people.reduce((s, p) => s + p.proteinTargetG, 0) / ctx.input.people.length;
  const wanted = avgTarget * share;
  if (wanted > 0) v += Math.min(c.perServing.protein_g / wanted, 1.3) * 3;

  // Healthy focus: gentle nudges, so protein targets and liked foods still decide most choices.
  const hf = ctx.input.healthFocus;
  if (hf?.nutrientDense && c.nutrientDense) {
    v += 2.5;
    reasons.push("nutrient-dense");
  }
  if (hf?.lowSugar && !c.lowSugar) v -= 4;
  if (hf?.light) v += c.light ? 1.5 : -1.5;

  if (c.anchors.some((a) => sameDayAnchors.has(a))) v -= 5;
  v -= varietyPenalty(c, slot, dayIdx, ctx.served, ctx.input.people);
  if (slot === "dinner" && c.anchors.some((a) => lunchAnchors.includes(a))) v -= 4;

  const uses = ctx.used.get(c.slug) ?? 0;
  v -= uses * 3;

  // With several cuisines chosen, nudge toward an even share so the largest library does not take every meal.
  const chosen = ctx.input.cuisines ?? [];
  if (chosen.length > 1 && cuisineApplies(slot) && fitsCuisines(c, chosen)) {
    const planned = chosen.reduce((sum, choice) => sum + (ctx.byCuisine.get(choice) ?? 0), 0);
    const share = ((ctx.byCuisine.get(choiceOf(c.cuisine)) ?? 0) + 1) / (planned + 1);
    v -= Math.max(0, share - 1 / chosen.length) * 3;
  }

  // Prefer a dish that leaves time for the rice or chutney it is eaten with.
  const limit = activeLimit(ctx.input.dates[dayIdx]!, ctx.input);
  if (limit !== null && c.activeMin + companionMinutes(c, slot, ctx.input.dinner) > limit) v -= NO_ROOM_PENALTY;
  v += ctx.rng();
  return { value: v, reasons };
}

function recentlyUsed(slug: string, dayIdx: number, ctx: Ctx): boolean {
  const last = ctx.lastUsedDay.get(slug);
  return last !== undefined && dayIdx - last <= NO_REPEAT_DAYS;
}

/**
 * Protein and energy for each person on each day, sides included. `mealTypes` says how much of a day the plan covers;
 * without it, the meal types that appear anywhere in the plan are used. A skipped meal lowers that day's energy target.
 */
export function summariseDays(
  slots: readonly PlannedSlot[], people: readonly PersonTarget[], byslug: ReadonlyMap<string, Candidate>, dates: readonly string[],
  mealTypes: readonly Slot[] = [...new Set(slots.map((s) => s.slot))],
  skipped: PlanInput["skipped"] = [],
): DayPersonSummary[] {
  const out: DayPersonSummary[] = [];
  for (const date of dates) {
    const coverage = dayCoverage(cookedMealTypes(mealTypes, date, skipped));
    for (const p of people) {
      let protein = 0;
      let kcal = 0;
      for (const s of slots) {
        if (s.date !== date) continue;
        for (const dish of [s, ...(s.sides ?? [])]) {
          const c = byslug.get(dish.recipeSlug);
          const servings = dish.servings[p.id] ?? 0;
          if (!c) continue;
          protein += c.perServing.protein_g * servings;
          kcal += c.perServing.kcal * servings;
        }
      }
      const status = protein >= p.proteinTargetG ? "met" : protein >= p.proteinTargetG * 0.85 ? "near" : "short";
      const energyTargetKcal = Math.round(dailyKcalOf(p) * coverage);
      const energyFloorKcal = Math.round(energyTargetKcal * ENERGY_FLOOR_SHARE);
      out.push({
        date, personId: p.id, proteinG: protein, kcal, proteinTargetG: p.proteinTargetG, status,
        energyTargetKcal, energyFloorKcal, energyStatus: kcal >= energyFloorKcal ? "met" : "under",
      });
    }
  }
  return out;
}

/**
 * What a set of meals fails to do: protein short, a liked ingredient never used, a pin not placed. Worked out from the
 * meals as they stand, so it stays right after swaps and skips.
 */
export function outcomeWarnings(slots: readonly PlannedSlot[], days: readonly DayPersonSummary[], input: PlanInput, byslug: ReadonlyMap<string, Candidate>): PlanWarning[] {
  const warnings: PlanWarning[] = [];
  const shakeOn = input.mealTypes.includes("shake");
  // A day with a meal left out on purpose is not short of anything.
  const partDays = new Set((input.skipped ?? []).map((x) => x.date));
  for (const d of days) {
    // Ignore shortfalls under 5 g: they are rounding, not a gap worth a banner.
    if (d.status === "met" || partDays.has(d.date) || d.proteinTargetG - d.proteinG < MIN_GAP_TO_REPORT_G) continue;
    warnings.push({ type: "protein_gap", date: d.date, personId: d.personId, gapG: Math.round(d.proteinTargetG - d.proteinG), suggestion: shakeOn ? "choose_proteins" : "add_shake" });
  }
  for (const d of days) {
    if (d.energyStatus === "met" || partDays.has(d.date) || d.energyFloorKcal - d.kcal < MIN_GAP_TO_REPORT_KCAL) continue;
    warnings.push({ type: "energy_gap", date: d.date, personId: d.personId, gapKcal: Math.round(d.energyFloorKcal - d.kcal) });
  }
  // A locked meal is kept even when a diet switch turned on later rules it out, so it is pointed out.
  const offDiet = (slug: string) => {
    const c = byslug.get(slug);
    return !!c && !dietAllows(c, input.people);
  };
  for (const s of slots) {
    if ([s, ...(s.sides ?? [])].some((dish) => offDiet(dish.recipeSlug))) warnings.push({ type: "off_diet", date: s.date, slot: s.slot, recipeSlug: s.recipeSlug });
  }
  const cuisines = input.cuisines ?? [];
  const cooked = slots.filter((s) => cuisineApplies(s.slot));
  const other = cooked.filter((s) => {
    const c = byslug.get(s.recipeSlug);
    return !!c && !fitsCuisines(c, cuisines);
  });
  if (other.length) warnings.push({ type: "other_cuisine", cuisines, meals: other.length, of: cooked.length });
  if (hasDinnerChoice(input.dinner)) {
    const dinners = slots.filter((s) => s.slot === "dinner");
    const misses = dinners.filter((s) => {
      const c = byslug.get(s.recipeSlug);
      return !!c && !fitsDinner(c, input.dinner);
    });
    if (misses.length) warnings.push({ type: "other_dinner", choice: input.dinner, meals: misses.length, of: dinners.length });
  }
  for (const p of input.people) {
    for (const liked of p.liked) {
      if (!slots.some((s) => [s, ...(s.sides ?? [])].some((dish) => byslug.get(dish.recipeSlug)?.ingredients.has(liked)))) warnings.push({ type: "liked_unused", personId: p.id, ingredient: liked });
    }
  }
  for (const pin of input.pinnedRecipes) {
    if (!slots.some((s) => s.recipeSlug === pin)) warnings.push({ type: "pinned_unplaced", recipeSlug: pin });
  }
  return warnings;
}

export function generatePlan(input: PlanInput, candidates: readonly Candidate[]): GeneratedPlan {
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const ctx: Ctx = { input, byslug, rng: mulberry32(input.seed), used: new Map(), lastUsedDay: new Map(), byCuisine: new Map(), served: [] };
  const cuisines = input.cuisines ?? [];
  const shares = slotShares(input.mealTypes);
  const slots: PlannedSlot[] = [];
  const warnings: PlanWarning[] = [];
  const mealOrder = SLOT_ORDER.filter((s) => input.mealTypes.includes(s));
  // A pin that a locked meal already serves has been placed.
  const pins = input.pinnedRecipes.filter((p) => !input.locked.some((l) => l.recipeSlug === p));
  const style = input.prepStyle ?? "variety";
  /** Batch style: the recipe last used in each slot, on which day, and for how many days running. */
  const lastBySlot = new Map<Slot, { slug: string; dayIdx: number; run: number }>();
  /** Leftovers style: tomorrow's lunch is tonight's dinner. */
  let leftoverForNextLunch: string | null = null;
  const sameBreakfast = input.sameBreakfast ?? false;
  /** The one breakfast repeated through the plan: a locked one if there is one, else the first chosen. */
  let breakfast = sameBreakfast ? byslug.get(input.locked.find((l) => l.slot === "breakfast")?.recipeSlug ?? "") : undefined;

  const place = (date: string, slot: Slot, dayIdx: number, c: Candidate, locked: boolean, reasons: string[], isLeftover = false) => {
    slots.push({ date, slot, recipeSlug: c.slug, servings: portionsFor(c, input.people, shares[slot] ?? 0.25), locked, reasons, isLeftover });
    ctx.used.set(c.slug, (ctx.used.get(c.slug) ?? 0) + 1);
    ctx.lastUsedDay.set(c.slug, dayIdx);
    if (cuisineApplies(slot)) ctx.byCuisine.set(choiceOf(c.cuisine), (ctx.byCuisine.get(choiceOf(c.cuisine)) ?? 0) + 1);
    ctx.served.push({ dayIdx, slot, candidate: c });
  };

  input.dates.forEach((date, dayIdx) => {
    const sameDayAnchors = new Set<string>();
    let lunchAnchors: readonly string[] = [];
    let pinnedToday = false;
    const carried = leftoverForNextLunch;
    leftoverForNextLunch = null;

    for (const slot of mealOrder) {
      if (input.skipped?.some((x) => x.date === date && x.slot === slot)) continue;
      const lock = input.locked.find((l) => l.date === date && l.slot === slot);
      const lockedCandidate = lock ? byslug.get(lock.recipeSlug) : undefined;
      let chosen: Candidate | undefined;
      let reasons: string[] = [];
      const last = lastBySlot.get(slot);
      // Batch style: a recipe that keeps may run for a few days in the same slot.
      const batch = style === "batch" && (slot === "lunch" || slot === "dinner");
      const prev = batch && last && last.dayIdx === dayIdx - 1 && last.run < MAX_BATCH_RUN ? last : undefined;

      const carriedCandidate = slot === "lunch" && carried && !lockedCandidate ? byslug.get(carried) : undefined;
      if (carriedCandidate && eligibleForLeftover(carriedCandidate, input.people)) {
        chosen = carriedCandidate;
        reasons = ["leftover from last night, no cooking"];
        place(date, slot, dayIdx, chosen, false, reasons, true);
      } else if (lockedCandidate) {
        chosen = lockedCandidate;
        reasons = ["locked by you"];
        // A locked meal that repeats last night's dinner or yesterday's cook is still a reheat, not a new cook.
        const reheat = (slot === "lunch" && carried === chosen.slug) || (prev?.slug === chosen.slug && chosen.batchFriendly);
        place(date, slot, dayIdx, chosen, true, reasons, reheat);
        // A locked meal keeps what was stored with it.
        const placed = slots[slots.length - 1]!;
        if (lock?.servings) placed.servings = { ...lock.servings };
        if (lock?.sides?.length) placed.sides = lock.sides.map((side) => ({ ...side }));
      } else if (slot === "breakfast" && breakfast && eligible(breakfast, slot, date, input)) {
        chosen = breakfast;
        reasons = ["same breakfast every day"];
        place(date, slot, dayIdx, chosen, false, reasons);
      } else {
        let pool = candidates.filter((c) => c.activeMin >= 0 && eligible(c, slot, date, input));
        if (sameBreakfast && slot === "breakfast" && !breakfast) {
          // Choose one that suits every day of the plan, weekdays included, when there is one.
          const everyDay = pool.filter((c) => input.dates.every((d) => eligible(c, slot, d, input)));
          if (everyDay.length) pool = everyDay;
        }
        // Later days of a batch run are reheats, not cooking, so this looks past the time limit: a weekend dish can
        // still be eaten on Monday.
        const previous = prev ? byslug.get(prev.slug) : undefined;
        const continuing = previous?.batchFriendly && eligibleForLeftover(previous, input.people) ? previous : undefined;
        let open = pool.filter((c) => !recentlyUsed(c.slug, dayIdx, ctx) && (ctx.used.get(c.slug) ?? 0) < MAX_USES_PER_PLAN);
        if (continuing && !open.includes(continuing)) open = [...open, continuing];
        if (open.length === 0) open = pool.filter((c) => !recentlyUsed(c.slug, dayIdx, ctx));
        if (open.length === 0) open = pool;
        if (open.length < 3) warnings.push({ type: "few_options", date, slot, options: open.length });
        if (open.length === 0) continue;

        // The chosen cuisines, for as long as one of them still passes the rules above; otherwise any cuisine, so no meal
        // is left empty or repeated sooner than it would be. A batch already being eaten carries on.
        // What was asked of dinner comes before the cuisine choice, as it is the narrower request; both fill with
        // other recipes rather than fail.
        const dinners = slot === "dinner" ? open.filter((c) => c === continuing || fitsDinner(c, input.dinner)) : open;
        const wanted = dinners.length ? dinners : open;
        const mine = cuisineApplies(slot) ? wanted.filter((c) => c === continuing || fitsCuisines(c, cuisines)) : wanted;
        const usable = mine.length ? mine : wanted;

        // One pinned recipe per day at most, in the first slot it fits, so pins spread across the plan.
        const pinIdx = pinnedToday ? -1 : pins.findIndex((p) => open.some((c) => c.slug === p));
        if (pinIdx >= 0) {
          chosen = open.find((c) => c.slug === pins[pinIdx]);
          pins.splice(pinIdx, 1);
          pinnedToday = true;
          reasons = ["pinned by you"];
        }
        if (!chosen) {
          let best = -Infinity;
          for (const c of usable) {
            const sc = score(c, slot, dayIdx, sameDayAnchors, lunchAnchors, shares[slot] ?? 0.25, ctx);
            if (continuing && c === continuing) {
              sc.value += 12;
            }
            if (sc.value > best) {
              best = sc.value;
              chosen = c;
              reasons = sc.reasons;
            }
          }
        }
        if (!chosen) continue;
        if (cuisineApplies(slot) && !fitsCuisines(chosen, cuisines) && !reasons.includes("pinned by you")) reasons = [...reasons, "another cuisine, as too few of yours fit"];
        if (slot === "dinner" && !fitsDinner(chosen, input.dinner) && !reasons.includes("pinned by you")) reasons = [...reasons, "another kind of dinner, as too few of your choice fit"];
        const reheat = chosen === continuing;
        if (reheat) reasons = [...reasons.filter((r) => r === "pinned by you"), "reheated from the last cook, no cooking"];
        place(date, slot, dayIdx, chosen, false, reasons, reheat);
        if (sameBreakfast && slot === "breakfast") breakfast ??= chosen;
      }
      if (chosen) {
        lastBySlot.set(slot, { slug: chosen.slug, dayIdx, run: last?.slug === chosen.slug ? last.run + 1 : 1 });
        if (slot === "dinner" && style === "leftovers" && chosen.fridgeDays >= 2 && input.mealTypes.includes("lunch")) leftoverForNextLunch = chosen.slug;
        for (const a of chosen.anchors) sameDayAnchors.add(a);
        if (slot === "lunch") lunchAnchors = chosen.anchors;
      }
    }
  });

  // Each main now gets its sides, breads and accompaniments, sized to make up the day's energy.
  const adjustable = new Set(slots.filter((s) => !s.locked).map(mealKey));
  const compose = () => composeMeals(slots, adjustable, input, candidates, mulberry32(input.seed ^ 0x51de5));
  let meals = compose();

  // Post-pass: close protein gaps by upgrading the snack, then report what is left.
  let upgraded = false;
  for (const day of summariseDays(meals, input.people, byslug, input.dates, input.mealTypes, input.skipped)) {
    if (day.status === "met") continue;
    const snack = slots.find((s) => s.date === day.date && s.slot === "snack" && !s.locked && !s.reasons.includes("pinned by you"));
    if (!snack) continue;
    const dayIdx = input.dates.indexOf(day.date);
    const current = byslug.get(snack.recipeSlug);
    // The variety rules of the main pass apply here too, counted over the whole plan because later days already exist.
    const fitsVariety = (slug: string) => {
      const uses = slots.filter((s) => s !== snack && s.recipeSlug === slug);
      return uses.length < MAX_USES_PER_PLAN && !uses.some((s) => Math.abs(input.dates.indexOf(s.date) - dayIdx) <= NO_REPEAT_DAYS);
    };
    const better = candidates
      .filter((c) => eligible(c, "snack", day.date, input) && c.slug !== snack.recipeSlug && fitsVariety(c.slug))
      .filter((c) => !current || c.perServing.protein_g > current.perServing.protein_g)
      .sort((a, b) => Number(fitsCuisines(b, cuisines)) - Number(fitsCuisines(a, cuisines)) || b.perServing.protein_g - a.perServing.protein_g)[0];
    if (better) {
      snack.recipeSlug = better.slug;
      snack.servings = portionsFor(better, input.people, shares.snack ?? 0.15);
      snack.reasons = ["higher-protein snack to close the gap"];
      upgraded = true;
    }
  }
  if (upgraded) meals = compose();
  const days = summariseDays(meals, input.people, byslug, input.dates, input.mealTypes, input.skipped);

  warnings.push(...outcomeWarnings(meals, days, input, byslug));

  return { slots: meals, days, warnings };
}

/** Three swap suggestions for one slot: same slot, similar or higher protein, not used lately. */
export function suggestSwaps(
  plan: GeneratedPlan,
  slotRef: { date: string; slot: Slot },
  input: PlanInput,
  candidates: readonly Candidate[],
  count = 3,
): Candidate[] {
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const current = plan.slots.find((s) => s.date === slotRef.date && s.slot === slotRef.slot);
  const currentCand = current ? byslug.get(current.recipeSlug) : undefined;
  const dayIdx = input.dates.indexOf(slotRef.date);
  const recent = new Set<string>();
  for (const s of plan.slots) {
    const i = input.dates.indexOf(s.date);
    if (Math.abs(i - dayIdx) <= NO_REPEAT_DAYS) recent.add(s.recipeSlug);
  }
  const target = currentCand?.perServing.protein_g ?? 0;
  const dinnerFit = (c: Candidate) => Number(slotRef.slot !== "dinner" || fitsDinner(c, input.dinner));
  const likedOf = (c: Candidate) => input.people.reduce((n, p) => n + [...p.liked].filter((l) => c.ingredients.has(l)).length, 0);
  return candidates
    .filter((c) => eligible(c, slotRef.slot, slotRef.date, input) && !recent.has(c.slug))
    .filter((c) => c.perServing.protein_g >= target * 0.85)
    .sort((a, b) => dinnerFit(b) - dinnerFit(a) || Number(fitsCuisines(b, input.cuisines ?? [])) - Number(fitsCuisines(a, input.cuisines ?? [])) || likedOf(b) - likedOf(a) || Math.abs(a.perServing.protein_g - target) - Math.abs(b.perServing.protein_g - target))
    .slice(0, count);
}
