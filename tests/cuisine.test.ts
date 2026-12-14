import { beforeAll, describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { AnonDraftSchema, AnonProfileSchema, planMatchesDraft } from "../lib/plan/anon-draft";
import { draftChoiceNotes, draftSwapOptions } from "../lib/plan/anon-edit";
import { anonFeasibility, generateAnonPlan } from "../lib/plan/anon-generate";
import type { AnonLibrary } from "../lib/plan/anon-library";
import { CreatePlanInput } from "../lib/plan/create-plan-input";
import { warningSentences } from "../lib/plan/warnings";
import { parseDraft, serializeDraft, toCreatePlanInput, type WizardDraft } from "../lib/plan/wizard";
import { buildCandidates } from "../lib/planner/candidates";
import {
  balanceForCuisines, CUISINE_CHOICES, cuisineNames, cuisinesFromBalance, fitsCuisines, setupCuisines, type CuisineChoice,
} from "../lib/planner/cuisine";
import { computeFeasibility } from "../lib/planner/feasibility";
import { generatePlan, outcomeWarnings, suggestSwaps } from "../lib/planner/generate";
import { DIET_FLAGS, type DietFlag } from "../lib/planner/diet";
import type { Candidate, PersonTarget, PlanInput, Slot } from "../lib/planner/types";
import { CUISINES } from "../lib/schemas";

const data = loadData(process.cwd());
let candidates: Candidate[];
let bySlug: Map<string, Candidate>;

beforeAll(() => {
  candidates = buildCandidates(data);
  bySlug = new Map(candidates.map((c) => [c.slug, c]));
});

const DATES = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
const MEALS: Slot[] = ["breakfast", "lunch", "dinner", "snack"];
const person = (diet: DietFlag[] = []): PersonTarget => ({
  id: "1", name: "One", proteinTargetG: 90, kcalTarget: null, estimatedKcal: 2200, liked: new Set(), avoided: new Set(), diet: new Set(diet),
});
const input = (cuisines: CuisineChoice[], over: Partial<PlanInput> = {}): PlanInput => ({
  dates: DATES, mealTypes: MEALS, people: [person()], cuisines, maxActiveMin: null, pinnedRecipes: [], locked: [], seed: 7, ...over,
});
const outside = (slugs: readonly { recipeSlug: string }[], cuisines: CuisineChoice[]) =>
  slugs.filter((s) => !fitsCuisines(bySlug.get(s.recipeSlug)!, cuisines));

describe("cuisine choices", () => {
  it("covers every cuisine in the library exactly once", () => {
    for (const cuisine of CUISINES) expect(CUISINE_CHOICES.filter((c) => fitsCuisines({ cuisine }, [c]))).toHaveLength(1);
    expect(fitsCuisines({ cuisine: "mexican" }, [])).toBe(true);
  });

  it("reads the old slider value: only its far ends exclude anything", () => {
    expect(cuisinesFromBalance(1)).toEqual(["indian"]);
    expect(cuisinesFromBalance(0.8)).toEqual(["indian"]);
    expect(cuisinesFromBalance(0.6)).toEqual([]);
    expect(cuisinesFromBalance(0.3)).toEqual([]);
    expect(cuisinesFromBalance(0)).toEqual(["mediterranean", "mexican", "asian", "global"]);
  });

  it("prefers stored choices, including none, over the slider value", () => {
    expect(setupCuisines([], 1)).toEqual([]);
    expect(setupCuisines(["mexican", "greek", "indian"], 0)).toEqual(["indian", "mexican"]);
    expect(setupCuisines(null, 1)).toEqual(["indian"]);
    expect(setupCuisines(undefined, undefined)).toEqual([]);
  });

  it("writes a slider value the previous release reads the same way", () => {
    expect(balanceForCuisines([])).toBe(0.6);
    expect(balanceForCuisines(["indian"])).toBe(1);
    expect(balanceForCuisines(["mexican"])).toBe(0);
    expect(balanceForCuisines(["indian", "mexican"])).toBe(0.6);
  });

  it("names several choices in a sentence", () => {
    expect(cuisineNames([])).toBe("");
    expect(cuisineNames(["indian"])).toBe("Indian");
    expect(cuisineNames(["indian", "mediterranean", "mexican"])).toBe("Indian, Mediterranean or Mexican");
  });
});

describe("planning with cuisine choices", () => {
  const diets: DietFlag[][] = [[], ["vegan"], ["no_onion_garlic"], [...DIET_FLAGS]];

  it("fills every meal for each choice under diet switches and time limits", () => {
    for (const cuisines of [[], ...CUISINE_CHOICES.map((c) => [c])] as CuisineChoice[][]) {
      for (const diet of diets) {
        for (const maxActiveMin of [null, 15]) {
          const plan = generatePlan(input(cuisines, { people: [person(diet)], maxActiveMin }), candidates);
          expect(plan.slots, `${cuisines}/${diet}/${maxActiveMin}`).toHaveLength(DATES.length * MEALS.length);
        }
      }
    }
  });

  it("keeps to a choice that can fill a week, with no note", () => {
    for (const cuisines of [["indian"], ["mediterranean"], ["indian", "mexican"]] as CuisineChoice[][]) {
      const plan = generatePlan(input(cuisines), candidates);
      expect(outside(plan.slots, cuisines)).toEqual([]);
      expect(plan.warnings.some((w) => w.type === "other_cuisine")).toBe(false);
    }
  });

  it("uses a small cuisine as far as it goes, then others, and says so", () => {
    const plan = generatePlan(input(["mexican"]), candidates);
    const mine = plan.slots.filter((s) => fitsCuisines(bySlug.get(s.recipeSlug)!, ["mexican"]));
    expect(mine.length).toBeGreaterThan(0);
    const others = outside(plan.slots, ["mexican"]);
    expect(plan.warnings).toContainEqual({ type: "other_cuisine", cuisines: ["mexican"], meals: others.length, of: plan.slots.length });
    expect(plan.slots.find((s) => s.slot === "breakfast")!.reasons).toContain("another cuisine, as too few of yours fit");
    const [note] = warningSentences(plan.warnings.filter((w) => w.type === "other_cuisine"), [], String, String);
    expect(note).toEqual({ text: `${others.length} of 28 meals are not Mexican. Where too few recipes of your cuisines fit, others fill the gap.` });
  });

  it("words one meal from another cuisine in the singular", () => {
    const [note] = warningSentences([{ type: "other_cuisine", cuisines: ["mexican"], meals: 1, of: 7 }], [], String, String);
    expect(note!.text).toMatch(/^1 of 7 meals is not Mexican\./);
  });

  it("uses each of several choices", () => {
    const plan = generatePlan(input(["indian", "mediterranean"]), candidates);
    for (const choice of ["indian", "mediterranean"] as const) {
      expect(plan.slots.filter((s) => fitsCuisines(bySlug.get(s.recipeSlug)!, [choice])).length).toBeGreaterThan(5);
    }
  });

  it("leaves shakes out of the choice", () => {
    const plan = generatePlan(input(["mexican"], { mealTypes: ["shake"] }), candidates);
    expect(plan.slots.length).toBeGreaterThan(0);
    expect(plan.warnings.some((w) => w.type === "other_cuisine")).toBe(false);
  });

  it("places a pinned recipe of another cuisine", () => {
    const pin = candidates.find((c) => c.cuisine === "indian" && c.mealSlots.includes("dinner") && c.course === "main" && c.activeMin <= 20)!;
    const plan = generatePlan(input(["mexican"], { pinnedRecipes: [pin.slug] }), candidates);
    expect(plan.slots.some((s) => s.recipeSlug === pin.slug)).toBe(true);
  });

  it("offers swaps from the chosen cuisines first", () => {
    const planInput = input(["mediterranean"]);
    const plan = generatePlan(planInput, candidates);
    const options = suggestSwaps(plan, { date: DATES[2]!, slot: "dinner" }, planInput, candidates);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((c) => fitsCuisines(c, ["mediterranean"]))).toBe(true);
  });

  it("reports nothing when no cuisine was chosen", () => {
    const planInput = input([]);
    const plan = generatePlan(planInput, candidates);
    expect(outcomeWarnings(plan.slots, plan.days, planInput, bySlug).some((w) => w.type === "other_cuisine")).toBe(false);
  });
});

describe("review step", () => {
  const ask = { personIds: [1], startDate: DATES[0]!, endDate: DATES[6]!, mealTypes: MEALS as ("breakfast" | "lunch" | "dinner" | "snack")[], maxActiveMin: null, pinned: [], healthFocus: { nutrientDense: false, lowSugar: false, light: false }, prepStyle: "leftovers" as const, prefs: {} };
  const notes = (cuisines: CuisineChoice[]) => computeFeasibility({ ...ask, cuisines }, candidates, [person()]).notes;

  it("says beforehand which meals have nothing in the chosen cuisine", () => {
    expect(notes(["mexican"]).join(" ")).toMatch(/No Mexican recipe fits for breakfast and snack\. About \d+ of 28 meals will come from other cuisines\./);
  });

  it("says when there are recipes but too few for the days", () => {
    // Without onion or garlic only a handful of Mexican dishes are left, fewer than the week needs.
    const out = computeFeasibility({ ...ask, mealTypes: ["lunch", "dinner"], cuisines: ["mexican"] }, candidates, [person(["no_onion_garlic"])]).notes.join(" ");
    expect(out).toMatch(/too few Mexican recipes that fit to fill these days\. About \d+ of 14 meals/);
  });

  it("says nothing when the choice fills the days", () => {
    expect(notes(["indian"]).join(" ")).not.toContain("other cuisines");
    expect(notes([]).join(" ")).not.toContain("other cuisines");
  });
});

describe("what was saved before the choices", () => {
  const profile = AnonProfileSchema.parse({ protein: { mode: "fixed", grams: 100 } });
  const library = (): AnonLibrary => ({ libraryVersion: "test", candidates, recipes: data.recipes, ingredients: data.ingredients }) as unknown as AnonLibrary;
  const old = { personIds: [1], startDate: DATES[0]!, endDate: DATES[6]!, mealTypes: MEALS as ("breakfast" | "lunch" | "dinner" | "snack")[], cuisineBalance: 1, maxActiveMin: null, pinned: [], prefs: {} };

  it("plans a device draft that holds only the slider value", () => {
    expect(CreatePlanInput.parse(old).cuisines).toBeUndefined();
    const made = generateAnonPlan({ setup: old, profile, library: library(), seed: 3, now: new Date("2026-12-13T10:00:00Z") });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(outside(made.plan.slots, ["indian"])).toEqual([]);
    expect(planMatchesDraft(made.draft, made.plan.slots, "1")).toBe(true);
    expect(AnonDraftSchema.parse(made.draft).setup.cuisineBalance).toBe(1);
    const options = draftSwapOptions(made.draft, profile, library(), { date: DATES[0]!, slot: "dinner" });
    expect(options.every((o) => fitsCuisines(bySlug.get(o.slug)!, ["indian"]))).toBe(true);
  });

  it("puts the note on a device plan too", () => {
    const made = generateAnonPlan({ setup: { ...old, cuisines: ["mexican"] }, profile, library: library(), seed: 3, now: new Date("2026-12-13T10:00:00Z") });
    if (!made.ok) throw new Error(made.error);
    expect(draftChoiceNotes(made.draft, profile, library())[0]!.text).toMatch(/^\d+ of 28 meals are not Mexican\./);
    const any = generateAnonPlan({ setup: { ...old, cuisines: [] }, profile, library: library(), seed: 3, now: new Date("2026-12-13T10:00:00Z") });
    if (!any.ok) throw new Error(any.error);
    expect(draftChoiceNotes(any.draft, profile, library())).toEqual([]);
  });

  it("checks such a draft the same way", () => {
    const check = anonFeasibility(old, profile, library());
    expect(check.ok).toBe(true);
  });

  it("reads a wizard draft kept in the tab from before the choices", () => {
    const base: WizardDraft = {
      personIds: [1], length: "7", start: DATES[0]!, customEnd: DATES[6]!, shoppingDay: null, prepDay: null, meals: ["dinner"],
      prepStyle: "leftovers", weekdayLimit: 20, weekendLimit: 999, diet: null, cuisines: [], dinnerStyles: [], proteinRichDinners: false, health: { nutrientDense: true, lowSugar: true, light: true }, pinned: [], prefs: {},
    };
    const { cuisines: _cuisines, ...rest } = base;
    const stored = (extra: object) => JSON.stringify({ v: 1, draft: { ...rest, ...extra } });
    expect(parseDraft(stored({ cuisine: 0 }), base).cuisines).toEqual(["mediterranean", "mexican", "asian", "global"]);
    expect(parseDraft(stored({ cuisine: 0.6 }), { ...base, cuisines: ["asian"] }).cuisines).toEqual([]);
    expect(parseDraft(stored({}), { ...base, cuisines: ["asian"] }).cuisines).toEqual(["asian"]);
    const chosen = { ...base, cuisines: ["mexican" as const] };
    expect(parseDraft(serializeDraft(chosen), base).cuisines).toEqual(["mexican"]);
    expect(toCreatePlanInput(chosen).cuisines).toEqual(["mexican"]);
  });
});
