import { isCompleteDinner, type DinnerChoice } from "./dinner-style";
import { cookedMealTypes, dailyKcalOf, dayCoverage, ENERGY_FLOOR_SHARE, SLOT_WEIGHT } from "./energy";
import { acceptable, activeLimit, isCompanion, MAX_SERVINGS, MIN_SERVINGS, portionsFor, slotShares } from "./rules";
import { addDays } from "./dates";
import { mulberry32 } from "./random";
import type { Candidate, PersonTarget, PlanInput, PlannedSide, PlannedSlot, Slot } from "./types";

/**
 * Turns a planned main into a meal: which sides, breads and accompaniments go with it, and how much of each person's
 * plate they fill. Portions of the main are sized by protein; rice, bread and sides make up the energy, and a main only
 * grows past its protein size when they cannot bring the day to its floor.
 */

export type PlateRole = "starch" | "vegetable" | "relish";

/** A dish with this much carbohydrate from grain already has its rice or bread. */
const STARCH_GRAIN_G = 20;
const STARCH_SIDE_GRAIN_G = 15;
const STEP = 0.25;
/** Even when the main uses the whole time limit, a plate that needs rice or bread still gets one this quick. */
export const STAPLE_MINUTES = 5;
const CHUTNEY_MINUTES = 10;
/** A day may overshoot the target by this share before companions are cut back: less when the person chose the number. */
const CEILING_CHOSEN = 1.05;
const CEILING_ESTIMATED = 1.1;
/** A one-dish dinner is not topped up for energy past this multiple of the meal's share of the protein target. */
const COMPLETE_PROTEIN_CEILING = 1.5;

const INDIAN = new Set(["indian", "indian-fusion"]);
const MEDITERRANEAN = new Set(["mediterranean", "middle-eastern", "global"]);

export function companionRole(c: Candidate): PlateRole {
  if (c.course === "bread") return "starch";
  if (c.course === "side") return c.grainCarbsG >= STARCH_SIDE_GRAIN_G ? "starch" : "vegetable";
  return "relish";
}

export interface Plate {
  /** Served whenever a recipe for the role exists. */
  required: PlateRole[];
  /** Added only when the meal is short of energy. */
  optional: PlateRole[];
  /** A second rice or bread, brought in only when the whole day would otherwise miss its floor. */
  reserve?: PlateRole[];
}

/** What goes on the plate beside this main. */
export function plateFor(main: Candidate, slot: Slot, dinner?: DinnerChoice): Plate {
  const none: Plate = { required: [], optional: [] };
  if (slot === "snack" || slot === "shake" || isCompanion(main) || main.course === "drink") return none;
  // A bowl or soup chosen as such is the whole dinner.
  if (isCompleteDinner(main, slot, dinner)) return none;
  if (slot === "breakfast") {
    // Dosa, chilla, upma and the like come with a chutney; porridge, yogurt bowls and scrambles do not.
    const tiffin = main.family === "chillas" || main.grainCarbsG >= STARCH_GRAIN_G;
    return tiffin && INDIAN.has(main.cuisine) && !main.sweet && !main.hasChutney ? { required: ["relish"], optional: [] } : none;
  }
  return { ...mainPlate(main), reserve: ["starch"] };
}

function mainPlate(main: Candidate): Plate {
  const starch: PlateRole[] = main.grainCarbsG >= STARCH_GRAIN_G || main.family === "chillas" ? [] : ["starch"];
  if (main.family === "salads" || main.family === "soups") return { required: starch, optional: [] };
  if (main.family === "chillas") return { required: [], optional: ["relish", "vegetable"] };
  if (INDIAN.has(main.cuisine)) {
    return starch.length ? { required: [...starch, "vegetable"], optional: ["relish"] } : { required: [], optional: ["relish", "vegetable"] };
  }
  return { required: starch, optional: ["vegetable", "relish"] };
}

/** Indian dishes go with Indian companions, Mediterranean with Mediterranean; other kitchens borrow plain ones. */
export function cuisineFits(main: Candidate, companion: Candidate, role: PlateRole, slot: Slot): boolean {
  // Raitas and pickles are too much at breakfast: a chutney is what belongs there.
  if (slot === "breakfast") return companion.slug.endsWith("chutney") && INDIAN.has(companion.cuisine);
  if (INDIAN.has(main.cuisine)) return INDIAN.has(companion.cuisine);
  if (MEDITERRANEAN.has(main.cuisine)) return MEDITERRANEAN.has(companion.cuisine);
  if (role === "starch") return companion.grainCarbsG >= STARCH_SIDE_GRAIN_G && companion.course === "side";
  return MEDITERRANEAN.has(companion.cuisine);
}

/** Hands-on minutes the things this main cannot go without need beside it: rice for a dal, a chutney for a chilla. */
export function companionMinutes(main: Candidate, slot: Slot, dinner?: DinnerChoice): number {
  const { required } = plateFor(main, slot, dinner);
  if (required.includes("relish")) return CHUTNEY_MINUTES;
  return required.includes("starch") ? STAPLE_MINUTES : 0;
}

export const mealKey = (m: { date: string; slot: string }) => `${m.date}|${m.slot}`;

/** When a companion is put on the plate: always, when its meal is short, or only when the day is. */
type Need = "required" | "optional" | "reserve";

interface Pick {
  candidate: Candidate;
  role: PlateRole;
  need: Need;
}

interface Item {
  meal: PlannedSlot;
  candidate: Candidate;
  role: PlateRole | "main";
  need: Need;
  servings: Record<string, number>;
  /** Most servings per person the top-up may reach, where that is under the usual limit. */
  cap?: Record<string, number>;
}

/** The largest portion of a one-dish dinner the top-up may give each person, never under what protein already sized. */
function completeDinnerCaps(meal: PlannedSlot, main: Candidate, input: PlanInput): Record<string, number> {
  const share = slotShares(input.mealTypes)[meal.slot] ?? 0;
  return Object.fromEntries(input.people.map((p) => {
    const most = Math.floor(((p.proteinTargetG * share * COMPLETE_PROTEIN_CEILING) / Math.max(main.perServing.protein_g, 1)) * 4) / 4;
    return [p.id, Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, meal.servings[p.id] ?? 0, most))];
  }));
}

/** Picks the companions for each adjustable meal, in date order, so the sides vary across the plan. */
function chooseCompanions(
  slots: readonly PlannedSlot[], adjustable: ReadonlySet<string>, input: PlanInput,
  byslug: ReadonlyMap<string, Candidate>, companions: readonly Candidate[], rng: () => number,
): Map<string, Pick[]> {
  const pool = companions.filter((c) => acceptable(c, input.people));
  const chosen = new Map<string, Pick[]>();
  const uses = new Map<string, number>();
  const usedOn = new Map<string, Set<string>>();
  const note = (date: string, slug: string) => {
    uses.set(slug, (uses.get(slug) ?? 0) + 1);
    usedOn.set(date, (usedOn.get(date) ?? new Set()).add(slug));
  };
  for (const m of slots) if (!adjustable.has(mealKey(m))) for (const side of m.sides ?? []) note(m.date, side.recipeSlug);

  for (const meal of slots) {
    const key = mealKey(meal);
    const main = byslug.get(meal.recipeSlug);
    if (!adjustable.has(key) || !main) continue;
    const plate = plateFor(main, meal.slot, input.dinner);

    // A reheated meal is eaten with what it was served with the first time, so nothing extra is cooked.
    if (meal.isLeftover) {
      const before = addDays(meal.date, -1);
      const source = slots.find((s) => s.date === before && s.recipeSlug === meal.recipeSlug && (s.slot === meal.slot || (meal.slot === "lunch" && s.slot === "dinner")));
      if (source) {
        const sides = adjustable.has(mealKey(source))
          ? chosen.get(mealKey(source)) ?? []
          : (source.sides ?? []).flatMap((side) => {
              const candidate = byslug.get(side.recipeSlug);
              return candidate && acceptable(candidate, input.people) ? [{ candidate, role: companionRole(candidate), need: "required" as const }] : [];
            });
        chosen.set(key, sides);
        for (const s of sides) note(meal.date, s.candidate.slug);
        continue;
      }
    }

    // The time limit covers the whole meal. Only a plate that cannot go without rice or bread may run over, by a quick one.
    const limit = activeLimit(meal.date, input);
    let minutesLeft = limit === null ? Number.POSITIVE_INFINITY : Math.max(limit - main.activeMin, plate.required.includes("starch") ? STAPLE_MINUTES : 0);
    const picks: Pick[] = [];
    const wanted = [
      ...plate.required.map((role) => ({ role, need: "required" as const })),
      ...plate.optional.map((role) => ({ role, need: "optional" as const })),
      ...(plate.reserve ?? []).map((role) => ({ role, need: "reserve" as const })),
    ];
    for (const { role, need } of wanted) {
      const options = pool.filter((c) => companionRole(c) === role && c.mealSlots.includes(meal.slot)
        && cuisineFits(main, c, role, meal.slot) && minutesFor(c, role, meal.slot) <= minutesLeft && c.activeMin <= (limit ?? c.activeMin) && !usedOn.get(meal.date)?.has(c.slug));
      let best: Candidate | undefined;
      let bestScore = -Infinity;
      for (const c of options) {
        let v = rng() * 3 - (uses.get(c.slug) ?? 0) * 1.5 - c.activeMin / 15;
        if (usedOn.get(addDays(meal.date, -1))?.has(c.slug)) v -= 3;
        if (c.favourite) v += 2;
        if (c.rating !== null && c.rating >= 4) v += 1;
        for (const p of input.people) for (const liked of p.liked) if (c.ingredients.has(liked)) v += 1;
        if (v > bestScore) {
          bestScore = v;
          best = c;
        }
      }
      if (!best) continue;
      minutesLeft -= minutesFor(best, role, meal.slot);
      picks.push({ candidate: best, role, need });
      note(meal.date, best.slug);
    }
    chosen.set(key, picks);
  }
  return chosen;
}

/** A tiffin chutney that keeps for days is made ahead, so it takes nothing from breakfast's time. */
export const minutesFor = (c: Candidate, role: PlateRole, slot: Slot) => (slot === "breakfast" && role === "relish" && c.fridgeDays >= 3 ? 0 : c.activeMin);

const kcalOf = (items: readonly Item[], id: string) => items.reduce((sum, i) => sum + i.candidate.perServing.kcal * (i.servings[id] ?? 0), 0);

/** Adds quarter servings, smallest portion first, while the total stays under `aim` (within half a step). */
function grow(items: Item[], all: readonly Item[], id: string, aim: number, upTo: number): void {
  for (;;) {
    const total = kcalOf(all, id);
    const next = items
      .filter((i) => (i.servings[id] ?? 0) < upTo && total + (i.candidate.perServing.kcal * STEP) / 2 <= aim)
      .sort((a, b) => (a.servings[id] ?? 0) - (b.servings[id] ?? 0))[0];
    if (!next) return;
    const now = next.servings[id] ?? 0;
    // A companion starts at half a serving: a quarter of a roti is not worth cooking.
    next.servings[id] = Math.min(upTo, now === 0 ? 0.5 : now + STEP);
  }
}

/**
 * The last resort for a day still under its floor: a quarter serving more of a main, the ones that bring the most energy
 * for their protein first, so a protein target is overshot as little as possible.
 */
function topUp(mains: Item[], all: readonly Item[], id: string, floor: number): void {
  const perProtein = (i: Item) => i.candidate.perServing.kcal / Math.max(i.candidate.perServing.protein_g, 1);
  const ordered = [...mains].sort((a, b) => perProtein(b) - perProtein(a));
  while (kcalOf(all, id) < floor) {
    const next = ordered.find((i) => (i.servings[id] ?? 0) < (i.cap?.[id] ?? MAX_SERVINGS) && i.candidate.perServing.kcal > 0);
    if (!next) return;
    next.servings[id] = Math.min(next.cap?.[id] ?? MAX_SERVINGS, (next.servings[id] ?? 0) + STEP);
  }
}

/** Cuts companions back, then drops them, for a person whose meals already pass their ceiling. */
function trim(items: Item[], all: readonly Item[], id: string, ceiling: number): void {
  const companions = items.filter((i) => i.role !== "main");
  for (;;) {
    if (kcalOf(all, id) <= ceiling) return;
    const next = companions.filter((i) => (i.servings[id] ?? 0) > 0.5).sort((a, b) => (b.servings[id] ?? 0) - (a.servings[id] ?? 0))[0];
    if (!next) break;
    next.servings[id] = next.servings[id]! - STEP;
  }
  for (const role of ["relish", "vegetable", "starch"] as const) {
    for (const item of companions.filter((i) => i.role === role)) {
      if (kcalOf(all, id) <= ceiling) return;
      delete item.servings[id];
    }
  }
}

/** Sizes one person's day. Only `open` items move; `fixed` ones count toward the total as they stand. */
function sizeDay(open: Item[], fixed: readonly Item[], person: PersonTarget, mealTypes: readonly Slot[]): void {
  const id = person.id;
  const all = [...fixed, ...open];
  const aim = dailyKcalOf(person) * dayCoverage(mealTypes);
  const ceiling = aim * (person.kcalTarget ? CEILING_CHOSEN : CEILING_ESTIMATED);
  const weights = mealTypes.reduce((sum, s) => sum + SLOT_WEIGHT[s], 0) || 1;

  const companions = (items: readonly Item[]) => items.filter((i) => i.role !== "main" && i.need !== "reserve");
  const required = (items: readonly Item[]) => companions(items).filter((i) => i.need === "required");
  for (const item of required(open)) item.servings[id] = item.role === "relish" ? 0.5 : 1;

  // First each meal is brought up to its own share of the day, so the energy does not all land on one plate.
  for (const meal of new Set(open.map((i) => i.meal))) {
    const mine = open.filter((i) => i.meal === meal);
    const budget = (aim * SLOT_WEIGHT[meal.slot]) / weights;
    grow(required(mine), mine, id, budget, 1.5);
    grow(companions(mine).filter((i) => i.need === "optional"), mine, id, budget, 1);
    grow(companions(mine), mine, id, budget, MAX_SERVINGS);
  }
  // Then whatever the day is still short of is shared out: sides first, a second rice or bread, and only then the mains.
  grow(companions(open), all, id, aim, MAX_SERVINGS);
  grow(open.filter((i) => i.need === "reserve"), all, id, aim, MAX_SERVINGS);
  const floor = Math.ceil(aim * ENERGY_FLOOR_SHARE);
  topUp(open.filter((i) => i.role === "main" && i.meal.slot === "snack"), all, id, floor);
  topUp(open.filter((i) => i.role === "main" && i.meal.slot !== "shake"), all, id, floor);
  trim(open, all, id, ceiling);
}

/**
 * Returns the plan with companions and portions filled in for the meals named in `adjustable` (date|slot). Those
 * meals must arrive with their protein-based portions. Other meals, such as locked ones, are returned as they are.
 */
export function composeMeals(
  slots: readonly PlannedSlot[], adjustable: ReadonlySet<string>, input: PlanInput,
  candidates: readonly Candidate[], rng: () => number,
): PlannedSlot[] {
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const chosen = chooseCompanions(slots, adjustable, input, byslug, candidates.filter(isCompanion), rng);
  return sizeMeals(slots, adjustable, chosen, input, byslug);
}

function sizeMeals(
  slots: readonly PlannedSlot[], adjustable: ReadonlySet<string>,
  chosen: ReadonlyMap<string, Pick[]>,
  input: PlanInput, byslug: ReadonlyMap<string, Candidate>,
): PlannedSlot[] {
  const result = slots.map((s) => ({ ...s, servings: { ...s.servings } }));
  const byDate = new Map<string, PlannedSlot[]>();
  for (const s of result) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);

  for (const meals of byDate.values()) {
    const open: Item[] = [];
    const fixed: Item[] = [];
    for (const meal of meals) {
      const main = byslug.get(meal.recipeSlug);
      const isOpen = adjustable.has(mealKey(meal));
      const bucket = isOpen ? open : fixed;
      if (main) {
        const cap = isOpen && isCompleteDinner(main, meal.slot, input.dinner) ? completeDinnerCaps(meal, main, input) : undefined;
        bucket.push({ meal, candidate: main, role: "main", need: "required", servings: meal.servings, ...(cap ? { cap } : {}) });
      }
      if (isOpen) {
        for (const pick of chosen.get(mealKey(meal)) ?? []) open.push({ meal, ...pick, servings: {} });
      } else {
        for (const side of meal.sides ?? []) {
          const candidate = byslug.get(side.recipeSlug);
          if (candidate) fixed.push({ meal, candidate, role: companionRole(candidate), need: "required", servings: side.servings });
        }
      }
    }
    const cooked = cookedMealTypes(input.mealTypes, meals[0]!.date, input.skipped);
    for (const person of input.people) sizeDay(open, fixed, person, cooked);
    for (const meal of meals) {
      if (!adjustable.has(mealKey(meal))) continue;
      const sides: PlannedSide[] = open
        .filter((i) => i.meal === meal && i.role !== "main" && Object.keys(i.servings).length > 0)
        .map((i) => ({ recipeSlug: i.candidate.slug, servings: i.servings }));
      if (sides.length) meal.sides = sides;
      else delete meal.sides;
    }
  }
  return result;
}

/**
 * Sizes meals whose recipe was just changed (a swap and whatever was eating its leftovers) and gives them their sides.
 * Every other meal in the plan stays exactly as it is.
 */
export function composeChanged(
  slots: readonly PlannedSlot[], changed: readonly { date: string; slot: string }[], input: PlanInput, candidates: readonly Candidate[],
): PlannedSlot[] {
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const keys = new Set(changed.map(mealKey));
  const shares = slotShares(input.mealTypes);
  const start = slots.map((s) => {
    const c = keys.has(mealKey(s)) ? byslug.get(s.recipeSlug) : undefined;
    if (!c) return s;
    const { sides: _old, ...meal } = s;
    void _old;
    return { ...meal, servings: portionsFor(c, input.people, shares[s.slot] ?? 0.25) };
  });
  return composeMeals(start, keys, input, candidates, mulberry32(input.seed ^ 0x5a9));
}
