import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { buildCandidates } from "../lib/planner/candidates";
import { datesBetween } from "../lib/planner/dates";
import type { CuisineChoice } from "../lib/planner/cuisine";
import { computeFeasibility } from "../lib/planner/feasibility";
import { dietAllows, dietFlagsOf, DIET_FLAGS, planDiet, type DietFlag } from "../lib/planner/diet";
import { dayCoverage, estimateKcal, ENERGY_FLOOR_SHARE } from "../lib/planner/energy";
import { generatePlan, mulberry32, suggestSwaps } from "../lib/planner/generate";
import { composeChanged } from "../lib/planner/compose";
import { leftoverChanges } from "../lib/planner/leftovers";
import { activeLimit, isCompanion } from "../lib/planner/rules";
import type { Candidate, GeneratedPlan, PersonTarget, PlanInput, PlannedSlot, Slot } from "../lib/planner/types";
import { dishesOf } from "../lib/plan/dishes";

let candidates: Candidate[];
let bySlug: Map<string, Candidate>;

beforeAll(() => {
  candidates = buildCandidates(loadData(path.resolve(__dirname, "..")));
  bySlug = new Map(candidates.map((c) => [c.slug, c]));
});

const person = (over: Partial<PersonTarget> = {}): PersonTarget => ({
  id: "p1", name: "One", proteinTargetG: 90, kcalTarget: null, estimatedKcal: 2400, liked: new Set(), avoided: new Set(), ...over,
});

const days = (n: number) => datesBetween("2026-12-14", new Date(Date.UTC(2026, 11, 13 + n)).toISOString().slice(0, 10));
const FULL: Slot[] = ["breakfast", "lunch", "dinner", "snack"];

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  dates: days(7), mealTypes: FULL, people: [person()], maxActiveMin: null, pinnedRecipes: [], locked: [], seed: 1, ...over,
});

const dishes = (plan: GeneratedPlan) => dishesOf(plan.slots).map((d) => ({ ...d, c: bySlug.get(d.recipeSlug)! }));
const diet = (...flags: DietFlag[]) => new Set<DietFlag>(flags);

/** A spread of households, meal choices, limits and plan lengths, the same on every run. */
function randomInput(seed: number): PlanInput {
  const rng = mulberry32(seed);
  const pick = <T,>(values: readonly T[]): T => values[Math.floor(rng() * values.length)]!;
  const mealTypes = pick<Slot[]>([FULL, ["dinner"], ["lunch", "dinner"], ["breakfast", "lunch", "dinner", "snack", "shake"], ["breakfast", "snack"]]);
  const people = Array.from({ length: pick([1, 2, 3]) }, (_, i) => person({
    id: `p${i}`,
    proteinTargetG: pick([60, 90, 130]),
    kcalTarget: pick([null, null, 1300, 1800, 3200]),
    estimatedKcal: pick([1600, 2200, 2900]),
    diet: pick([diet(), diet(), diet("vegan"), diet("dairy_free"), diet("no_onion_garlic")]),
    avoided: new Set(pick([[], [], ["paneer"], ["tofu-extra-firm"], ["chickpeas-canned"]])),
  }));
  return input({
    dates: days(pick([1, 7, 14])), mealTypes, people, seed,
    prepStyle: pick(["variety", "leftovers", "batch"] as const),
    cuisines: pick<CuisineChoice[]>([[], [], ["indian"], ["mexican"], ["global"], ["asian"], ["indian", "mediterranean"]]),
    maxActiveMin: pick([null, null, 10]),
    weekdayMaxActiveMin: pick([null, null, 15]),
    weekendMaxActiveMin: pick([null, null, 8]),
  });
}

describe("every generated plan", () => {
  const cases = Array.from({ length: 60 }, (_, i) => i + 1);

  it.each(cases)("keeps the hard rules (case %i)", (seed) => {
    const given = randomInput(seed);
    const plan = generatePlan(given, candidates);

    const keys = plan.slots.map((s) => `${s.date}|${s.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(plan.slots.every((s) => given.mealTypes.includes(s.slot) && given.dates.includes(s.date))).toBe(true);
    // Every requested meal is either served or explained.
    for (const date of given.dates) for (const slot of given.mealTypes) {
      if (!keys.includes(`${date}|${slot}`)) expect(plan.warnings).toContainEqual({ type: "few_options", date, slot, options: 0 });
    }

    for (const d of dishes(plan)) {
      expect(dietAllows(d.c, given.people), d.recipeSlug).toBe(true);
      expect(given.people.every((p) => [...p.avoided].every((a) => !d.c.ingredients.has(a))), d.recipeSlug).toBe(true);
      expect(isCompanion(d.c), d.recipeSlug).toBe(d.side);
      if (!d.side) expect(d.c.family === "shakes").toBe(d.slot === "shake");
      for (const servings of Object.values(d.portions)) {
        expect(servings).toBeGreaterThanOrEqual(0.5);
        expect(servings).toBeLessThanOrEqual(2);
        expect(Number.isInteger(servings * 4)).toBe(true);
      }
    }

    for (const meal of plan.slots.filter((s) => !s.isLeftover)) {
      const limit = activeLimit(meal.date, given);
      if (limit === null) continue;
      expect(bySlug.get(meal.recipeSlug)!.activeMin).toBeLessThanOrEqual(limit);
      // Companions share what the main leaves, with room for one quick staple.
      // A breakfast chutney that keeps three days is made ahead.
      const whole = dishesOf([meal]).map((d) => bySlug.get(d.recipeSlug)!)
        .reduce((sum, c) => sum + (meal.slot === "breakfast" && c.course === "accompaniment" && c.fridgeDays >= 3 ? 0 : c.activeMin), 0);
      // Only a main without rice or bread of its own may be taken over the limit, and only by a quick one.
      expect(whole).toBeLessThanOrEqual(limit + (bySlug.get(meal.recipeSlug)!.grainCarbsG < 20 ? 5 : 0));
    }

    // A day under the floor is always reported.
    for (const d of plan.days) {
      if (d.energyFloorKcal - d.kcal < 25) continue;
      expect(plan.warnings).toContainEqual({ type: "energy_gap", date: d.date, personId: d.personId, gapKcal: Math.round(d.energyFloorKcal - d.kcal) });
    }

    expect(generatePlan(given, candidates)).toEqual(plan);
  });
});

describe("variety", () => {
  it.each([7, 14, 31])("does not repeat a main within three days or use it more than twice over %i days", (length) => {
    for (let seed = 1; seed <= 8; seed++) {
      const dates = days(length);
      const plan = generatePlan(input({ dates, seed }), candidates);
      expect(plan.slots).toHaveLength(length * FULL.length);
      for (const slug of new Set(plan.slots.map((s) => s.recipeSlug))) {
        const at = plan.slots.filter((s) => s.recipeSlug === slug).map((s) => dates.indexOf(s.date)).sort((a, b) => a - b);
        // With a long plan a slot can run out of unused recipes; up to a fortnight it never does.
        if (length <= 14) expect(at.length, slug).toBeLessThanOrEqual(2);
        for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!, slug).toBeGreaterThan(3);
      }
    }
  });

  it("spreads the main proteins over the week", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const plan = generatePlan(input({ seed }), candidates);
      const uses = new Map<string, number>();
      for (const s of plan.slots) for (const a of bySlug.get(s.recipeSlug)!.anchors) uses.set(a, (uses.get(a) ?? 0) + 1);
      expect(Math.max(...uses.values()) / plan.slots.length).toBeLessThanOrEqual(0.25);
    }
  });
});

describe("energy floor", () => {
  it.each([1600, 2200, 2900])("brings full days to the floor for a %i kcal estimate", (estimatedKcal) => {
    let total = 0;
    let short = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const plan = generatePlan(input({ dates: days(14), seed, people: [person({ estimatedKcal })] }), candidates);
      for (const d of plan.days) {
        expect(d.energyTargetKcal).toBe(estimatedKcal);
        expect(d.energyStatus).toBe(d.kcal >= estimatedKcal * ENERGY_FLOOR_SHARE ? "met" : "under");
        // Even a day of light dishes under the weekday time limit gets close.
        expect(d.kcal).toBeGreaterThan(estimatedKcal * 0.83);
        total++;
        if (d.energyStatus === "under") short++;
      }
    }
    expect(short / total).toBeLessThanOrEqual(0.02);
  });

  it("gives two people their own portions of the same dishes", () => {
    const plan = generatePlan(input({ people: [person({ id: "big", estimatedKcal: 3000 }), person({ id: "small", estimatedKcal: 1700 })] }), candidates);
    for (const date of days(7)) {
      const of = (id: string) => plan.days.find((d) => d.date === date && d.personId === id)!.kcal;
      expect(of("big")).toBeGreaterThan(of("small") + 700);
    }
  });

  it("never lets companions take someone past a calorie target they chose", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const plan = generatePlan(input({ seed, people: [person({ kcalTarget: 1400 })] }), candidates);
      for (const d of plan.days) {
        const sided = plan.slots.some((s) => s.date === d.date && s.sides?.some((side) => side.servings.p1));
        if (sided) expect(d.kcal).toBeLessThanOrEqual(1400 * 1.05);
      }
    }
  });

  it("holds a single planned meal to its own share of the day", () => {
    expect(dayCoverage(["dinner"])).toBeCloseTo(0.3);
    expect(dayCoverage(["breakfast", "lunch", "dinner"])).toBe(1);
    const plan = generatePlan(input({ mealTypes: ["dinner"] }), candidates);
    expect(plan.days[0]!.energyTargetKcal).toBe(720);
  });

  it("serves rice or bread with a dal and a chutney with a dosa", () => {
    const locked = (slot: Slot, recipeSlug: string) => [{ date: days(1)[0]!, slot, recipeSlug }];
    // A pinned recipe is not locked, so the composer dresses it.
    const dal = generatePlan(input({ dates: days(1), mealTypes: ["dinner"], pinnedRecipes: ["dal-tadka"] }), candidates).slots[0]!;
    expect(dal.recipeSlug).toBe("dal-tadka");
    expect(dal.sides!.some((s) => bySlug.get(s.recipeSlug)!.course === "bread" || bySlug.get(s.recipeSlug)!.grainCarbsG >= 15)).toBe(true);
    const breakfast = (slug: string) => generatePlan(input({ dates: days(1), pinnedRecipes: [slug] }), candidates).slots.find((s) => s.slot === "breakfast")!;
    expect(breakfast("besan-chilla").sides!.map((s) => s.recipeSlug).join()).toContain("chutney");
    // This dosa already has a chutney among its parts.
    expect(breakfast("plain-dosa").sides).toBeUndefined();
    // A locked meal keeps exactly what was stored with it.
    const kept = generatePlan(input({ dates: days(1), mealTypes: ["dinner"], locked: locked("dinner", "dal-tadka") }), candidates).slots[0]!;
    expect(kept.sides).toBeUndefined();
  });

  it("estimates energy from the profile with Mifflin-St Jeor", () => {
    const profile = { sex: "male", birthDate: "1986-12-20", heightCm: 180, weightKg: 80, activityLevel: "moderate" } as const;
    // 39 years old the day before the birthday: (800 + 1125 - 195 + 5) * 1.55
    expect(estimateKcal(profile, "2026-12-19")).toBe(2690);
    expect(estimateKcal(profile, "2026-12-20")).toBe(2680);
    expect(estimateKcal({ ...profile, sex: "female" }, "2026-12-19")).toBe(2430);
    expect(estimateKcal({ ...profile, sex: "other" }, "2026-12-19")).toBe(2560);
  });
});

describe("diet switches", () => {
  const sets: DietFlag[][] = [["no_onion_garlic"], ["vegan"], ["dairy_free"], [...DIET_FLAGS]];

  it.each(sets)("leaves no meal empty for %s over 31 days", (...flags) => {
    const plan = generatePlan(input({ dates: days(31), mealTypes: [...FULL, "shake"], people: [person({ diet: diet(...flags) })] }), candidates);
    expect(plan.slots).toHaveLength(31 * 5);
    expect(plan.warnings.filter((w) => w.type === "few_options" && w.options === 0)).toEqual([]);
    for (const d of dishes(plan)) expect(dietAllows(d.c, [{ diet: diet(...flags) }])).toBe(true);
  });

  it("applies one person's switch to the whole table", () => {
    const people = [person({ id: "a" }), person({ id: "b", diet: diet("vegan") })];
    expect([...planDiet(people)]).toEqual(["vegan"]);
    for (const d of dishes(generatePlan(input({ people }), candidates))) expect(d.c.diet.vegan).toBe(true);
  });

  it("ignores stored flags it does not know", () => {
    expect([...dietFlagsOf(["vegetarian", "vegan"])]).toEqual(["vegan"]);
    expect(dietFlagsOf(null).size).toBe(0);
  });

  it("filters swap suggestions and leftovers", () => {
    const people = [person({ diet: diet("vegan") })];
    const given = input({ people });
    const plan = generatePlan(given, candidates);
    for (const slot of plan.slots.slice(0, 8)) {
      for (const option of suggestSwaps(plan, slot, given, candidates, 10)) expect(option.diet.vegan).toBe(true);
    }
    const dairy = candidates.find((c) => !c.diet.vegan && c.fridgeDays >= 3 && c.mealSlots.includes("dinner") && !isCompanion(c))!;
    const meals = [
      { date: "2026-12-14", slot: "dinner", recipeSlug: "x", locked: false },
      { date: "2026-12-15", slot: "lunch", recipeSlug: "x", locked: false, isLeftover: true },
    ];
    expect(leftoverChanges(meals, meals[0]!, dairy, people)).toEqual([{ date: "2026-12-15", slot: "lunch", recipeSlug: "x", isLeftover: false }]);
  });

  it("warns when a locked meal no longer fits", () => {
    const plan = generatePlan(input({ people: [person({ diet: diet("vegan") })], locked: [{ date: days(1)[0]!, slot: "dinner", recipeSlug: "palak-paneer" }] }), candidates);
    expect(plan.warnings).toContainEqual({ type: "off_diet", date: days(1)[0]!, slot: "dinner", recipeSlug: "palak-paneer" });
  });
});

describe("time limits", () => {
  it("uses the weekday and weekend limits over the single one", () => {
    const limits = { maxActiveMin: 30, weekdayMaxActiveMin: 10, weekendMaxActiveMin: 25 };
    expect(activeLimit("2026-12-18", limits)).toBe(10); // Friday
    expect(activeLimit("2026-12-19", limits)).toBe(25); // Saturday
    expect(activeLimit("2026-12-18", { maxActiveMin: null })).toBe(20);
    expect(activeLimit("2026-12-19", { maxActiveMin: null })).toBeNull();
    expect(activeLimit("2026-12-19", { maxActiveMin: 30, weekdayMaxActiveMin: 10 })).toBe(30);
  });
});

describe("feasibility", () => {
  const ask = { personIds: [1], startDate: "2026-12-14", endDate: "2026-12-20", mealTypes: ["breakfast", "dinner"] as Slot[], cuisineBalance: 0.6, maxActiveMin: null, pinned: [], healthFocus: { nutrientDense: false, lowSugar: false, light: false }, prepStyle: "variety" as const, prefs: {} };

  it("counts only recipes that fit the diet switches and says which are on", () => {
    const open = computeFeasibility(ask, candidates, [person()]);
    const vegan = computeFeasibility(ask, candidates, [person({ diet: diet("vegan") })]);
    for (const [i, slot] of vegan.slots.entries()) {
      expect(slot.eligible).toBeLessThan(open.slots[i]!.eligible);
      expect(slot.eligible).toBeGreaterThan(0);
      expect(slot.total).toBe(open.slots[i]!.total);
    }
    expect(vegan.notes).toContain("Only recipes that are vegan are used.");
  });

  it("counts by the stricter of the weekday and weekend limits", () => {
    const weekend = computeFeasibility({ ...ask, weekendMaxActiveMin: 5 }, candidates, [person()]);
    const plain = computeFeasibility(ask, candidates, [person()]);
    expect(weekend.slots[0]!.eligible).toBeLessThan(plain.slots[0]!.eligible);
  });
});

describe("small pools", () => {
  const one = (slot: Slot) => candidates.find((c) => !isCompanion(c) && c.family !== "shakes" && c.mealSlots.includes(slot))!;

  it("repeats the only recipe there is and says so", () => {
    const only = one("dinner");
    const plan = generatePlan(input({ mealTypes: ["dinner"] }), [only]);
    expect(plan.slots.map((s) => s.recipeSlug)).toEqual(Array(7).fill(only.slug));
    expect(plan.slots.every((s) => s.sides === undefined)).toBe(true);
    expect(plan.warnings.filter((w) => w.type === "few_options")).toHaveLength(7);
    expect(plan.warnings.some((w) => w.type === "energy_gap")).toBe(plan.days.some((d) => d.energyFloorKcal - d.kcal >= 25));
  });

  it("leaves a meal empty rather than breaking a rule", () => {
    const plan = generatePlan(input(), []);
    expect(plan.slots).toEqual([]);
    expect(plan.warnings.filter((w) => w.type === "few_options" && w.options === 0)).toHaveLength(28);
  });
});

describe("composeChanged", () => {
  it("sizes and dresses only the meals that changed", () => {
    const given = input();
    const plan = generatePlan(given, candidates);
    const target = plan.slots.find((s) => s.slot === "dinner")!;
    const next: PlannedSlot[] = plan.slots.map((s) => (s === target ? { ...s, recipeSlug: "dal-tadka" } : s));
    const out = composeChanged(next, [target], given, candidates);
    expect(out.filter((s) => s.date !== target.date || s.slot !== target.slot)).toEqual(plan.slots.filter((s) => s !== target));
    const changed = out.find((s) => s.date === target.date && s.slot === target.slot)!;
    expect(changed.recipeSlug).toBe("dal-tadka");
    expect(changed.sides?.length).toBeGreaterThan(0);
  });
});
