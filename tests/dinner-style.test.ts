import { describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { anonymousRecipeFilters, recipeFilters } from "../lib/filters/recipes";
import { applyFilters, defaultState, parseFilterParams } from "../lib/filters";
import { libraryRecipeCards } from "../lib/library/anonymous";
import { AnonProfileSchema } from "../lib/plan/anon-draft";
import { changeDraftSide, draftChoiceNotes, draftSideOptions, swapDraftSlot } from "../lib/plan/anon-edit";
import { anonFeasibility, generateAnonPlan } from "../lib/plan/anon-generate";
import { buildAnonLibraryPayload, hydrateAnonLibrary } from "../lib/plan/anon-library";
import { CreatePlanInput } from "../lib/plan/create-plan-input";
import { parseDraft, serializeDraft, toCreatePlanInput, type WizardDraft } from "../lib/plan/wizard";
import { warningSentences } from "../lib/plan/warnings";
import { composeChanged, plateFor } from "../lib/planner/compose";
import { dinnerChoice, dinnerPhrase, dinnerSummary, fitsDinner, isCompleteDinner, PROTEIN_RICH_DINNER_G, type DinnerChoice } from "../lib/planner/dinner-style";
import { computeFeasibility } from "../lib/planner/feasibility";
import { generatePlan, suggestSwaps } from "../lib/planner/generate";
import { MAX_SERVINGS, slotShares } from "../lib/planner/rules";
import { sideAdditions, sideChanges } from "../lib/planner/sides";
import { buildCandidates } from "../lib/planner/candidates";
import type { Candidate, PersonTarget, PlanInput, Slot } from "../lib/planner/types";
import { STYLED, withDishStyles } from "./helpers/dinner-fixture";

const data = withDishStyles(loadData(process.cwd()));
const candidates = buildCandidates(data);
const bySlug = new Map(candidates.map((c) => [c.slug, c]));
const styled = (slug: string) => bySlug.get(slug)!;

const DATES = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
const MEALS: Slot[] = ["breakfast", "lunch", "dinner", "snack"];
const person = (over: Partial<PersonTarget> = {}): PersonTarget => ({
  id: "1", name: "One", proteinTargetG: 90, kcalTarget: null, estimatedKcal: 2200, liked: new Set(), avoided: new Set(), diet: new Set(), ...over,
});
const choice = (styles: DinnerChoice["styles"] = [], proteinRich = false): DinnerChoice => ({ styles, proteinRich });
const input = (dinner?: DinnerChoice, over: Partial<PlanInput> = {}): PlanInput => ({
  dates: DATES, mealTypes: MEALS, people: [person()], dinner, maxActiveMin: null, prepStyle: "variety", pinnedRecipes: [], locked: [], seed: 7, ...over,
});
const dinners = <T extends { slot: string }>(slots: readonly T[]) => slots.filter((s) => s.slot === "dinner");

describe("dinner choice", () => {
  it("matches a dish by style and by computed protein per serving", () => {
    const soup = { dishStyle: "soup" as const, perServing: { protein_g: PROTEIN_RICH_DINNER_G } };
    expect(fitsDinner(soup, undefined)).toBe(true);
    expect(fitsDinner(soup, choice(["soup"], true))).toBe(true);
    expect(fitsDinner({ ...soup, perServing: { protein_g: 24.9 } }, choice(["soup"], true))).toBe(false);
    expect(fitsDinner(soup, choice(["grain-bowl"]))).toBe(false);
    expect(fitsDinner({ perServing: soup.perServing }, choice(["soup"]))).toBe(false);
    expect(fitsDinner({ perServing: soup.perServing }, choice([], true))).toBe(true);
  });

  it("is complete only as a dinner of a style that was asked for", () => {
    const soup = { dishStyle: "soup" as const };
    expect(isCompleteDinner(soup, "dinner", choice(["soup"]))).toBe(true);
    expect(isCompleteDinner(soup, "lunch", choice(["soup"]))).toBe(false);
    expect(isCompleteDinner(soup, "dinner", choice(["grain-bowl"]))).toBe(false);
    expect(isCompleteDinner(soup, "dinner", choice([], true))).toBe(false);
    expect(isCompleteDinner(soup, "dinner", undefined)).toBe(false);
  });

  it("reads stored values and words them plainly", () => {
    expect(dinnerChoice(null, null)).toEqual(choice());
    expect(dinnerChoice(["soup", "stew", "grain-bowl"], true)).toEqual(choice(["grain-bowl", "soup"], true));
    expect(dinnerPhrase(choice(["grain-bowl", "soup"]))).toBe("a grain bowl or soup");
    expect(dinnerPhrase(choice(["salad-bowl"], true))).toBe("a salad bowl with at least 25 g protein");
    expect(dinnerPhrase(choice([], true))).toBe("protein-rich (25 g or more a serving)");
    expect(dinnerSummary(choice())).toBe("Any dinner");
    expect(dinnerSummary(choice(["soup"], true))).toBe("Soups. Protein-rich");
  });
});

describe("planning dinners", () => {
  it("serves a chosen style as the whole dinner and leaves other meals alone", () => {
    const plan = generatePlan(input(choice(["grain-bowl", "salad-bowl", "soup"])), candidates);
    expect(plan.slots).toHaveLength(DATES.length * MEALS.length);
    for (const d of dinners(plan.slots)) {
      expect(styled(d.recipeSlug).dishStyle).toBeDefined();
      expect(d.sides).toBeUndefined();
      expect(d.servings["1"]).toBeLessThanOrEqual(MAX_SERVINGS);
    }
    expect(plan.slots.filter((s) => s.slot === "lunch").some((s) => s.sides?.length)).toBe(true);
    expect(plan.warnings.some((w) => w.type === "other_dinner")).toBe(false);
    // A dish of a chosen style eaten at another meal keeps its usual plate.
    const salad = styled("three-bean-salad");
    expect(plateFor(salad, "dinner", choice(["salad-bowl"]))).toEqual({ required: [], optional: [] });
    expect(plateFor(salad, "lunch", choice(["salad-bowl"]))).not.toEqual({ required: [], optional: [] });
  });

  it("does not push a one-dish dinner far past its share of the protein target", () => {
    const share = slotShares(MEALS).dinner!;
    for (const kcal of [2200, 3500]) {
      const eater = person({ estimatedKcal: kcal });
      const plan = generatePlan(input(choice(["grain-bowl"]), { people: [eater] }), candidates);
      for (const d of dinners(plan.slots)) {
        const c = styled(d.recipeSlug);
        const sized = Math.max(0.5, Math.min(2, Math.round((eater.proteinTargetG * share) / c.perServing.protein_g * 4) / 4));
        const most = Math.max(sized, eater.proteinTargetG * share * 1.5 / c.perServing.protein_g);
        expect(d.servings["1"], c.slug).toBeLessThanOrEqual(most);
      }
    }
  });

  it("plans as before when nothing is chosen", () => {
    expect(generatePlan(input(choice()), candidates)).toEqual(generatePlan(input(undefined), candidates));
  });

  it("keeps protein-rich dinners at 25 g or more, with their usual sides", () => {
    const plan = generatePlan(input(choice([], true)), candidates);
    for (const d of dinners(plan.slots)) expect(styled(d.recipeSlug).perServing.protein_g).toBeGreaterThanOrEqual(25);
    expect(dinners(plan.slots).some((d) => d.sides?.length)).toBe(true);
  });

  it("fills with other dinners and says so when the choice cannot fill the days", () => {
    const vegan = person({ diet: new Set(["vegan"]) });
    for (const dinner of [choice(["soup"], true), choice(["salad-bowl"])]) {
      const over = { people: [vegan], maxActiveMin: 15, cuisines: ["mexican" as const] };
      const plan = generatePlan(input(dinner, over), candidates);
      expect(plan.slots).toHaveLength(DATES.length * MEALS.length);
      const misses = dinners(plan.slots).filter((d) => !fitsDinner(styled(d.recipeSlug), dinner));
      expect(misses.length).toBeGreaterThan(0);
      expect(plan.warnings).toContainEqual({ type: "other_dinner", choice: dinner, meals: misses.length, of: 7 });
      expect(misses[0]!.reasons).toContain("another kind of dinner, as too few of your choice fit");
    }
    const [note] = warningSentences([{ type: "other_dinner", choice: choice(["soup"]), meals: 1, of: 7 }], [], String, String);
    expect(note).toEqual({ text: "1 of 7 dinners is not a soup. Where too few recipes fit, other dinners fill the gap." });
  });

  it("carries a one-dish dinner to lunch without adding to it", () => {
    const plan = generatePlan(input(choice(["grain-bowl", "soup"]), { prepStyle: "leftovers" }), candidates);
    const carried = plan.slots.filter((s) => s.slot === "lunch" && s.isLeftover);
    expect(carried.length).toBeGreaterThan(0);
    for (const lunch of carried) expect(lunch.sides).toBeUndefined();
  });

  it("sizes a swapped meal by what it becomes, and offers fitting swaps first", () => {
    const planInput = input(choice(["soup"]));
    const plan = generatePlan(planInput, candidates);
    const target = dinners(plan.slots)[0]!;
    const swapTo = (slug: string) => composeChanged(plan.slots.map((s) => (s === target ? { ...s, recipeSlug: slug } : s)), [target], planInput, candidates)
      .find((s) => s.date === target.date && s.slot === "dinner")!;
    expect(swapTo("dal-tadka").sides?.length).toBeGreaterThan(0);
    expect(swapTo("fasolada").sides).toBeUndefined();
    const options = suggestSwaps(plan, { date: target.date, slot: "dinner" }, planInput, candidates);
    expect(options[0]!.dishStyle).toBe("soup");
  });

  it("lets a side be added to a one-dish dinner by hand, for it and its leftovers", () => {
    const planInput = input(choice(["soup"]), { prepStyle: "leftovers" });
    const plan = generatePlan(planInput, candidates);
    const meal = dinners(plan.slots).find((d) => plan.slots.some((s) => s.isLeftover && s.recipeSlug === d.recipeSlug && s.date > d.date))!;
    const options = sideAdditions(meal, planInput, candidates);
    expect(options.length).toBeGreaterThan(0);
    const changes = sideChanges(plan.slots, meal, null, options[0]!, candidates);
    expect(changes.length).toBeGreaterThan(1);
    for (const change of changes) expect(change.sides).toEqual([{ recipeSlug: options[0]!.slug, servings: { "1": 1 } }]);
    const lunch = plan.slots.find((s) => s.slot === "lunch" && !s.isLeftover)!;
    expect(sideAdditions({ ...lunch, sides: [] }, planInput, candidates)).toEqual([]);
    expect(sideAdditions({ ...meal, sides: [{ recipeSlug: options[0]!.slug, servings: {} }] }, planInput, candidates)).toEqual([]);
    expect(sideChanges(plan.slots, meal, null, null, candidates)).toEqual([]);
  });
});

describe("review step", () => {
  const ask = {
    personIds: [1], startDate: DATES[0]!, endDate: DATES[6]!, mealTypes: MEALS as ("breakfast" | "lunch" | "dinner" | "snack")[],
    maxActiveMin: null, pinned: [], healthFocus: { nutrientDense: false, lowSugar: false, light: false }, prepStyle: "variety" as const, prefs: {},
  };
  const notes = (over: object, people = [person()]) => computeFeasibility({ ...ask, ...over }, candidates, people).notes.join(" ");

  it("says beforehand when the dinner choice cannot fill the days", () => {
    expect(notes({ dinnerStyles: ["soup"], proteinRichDinners: true }, [person({ diet: new Set(["vegan"]) })]))
      .toMatch(/No dinner recipe that is a soup with at least 25 g protein fits your choices\. About 7 of 7 dinners will be other dinners\./);
    expect(notes({ dinnerStyles: ["soup"], endDate: "2027-01-10" })).toMatch(/Too few dinner recipes that are a soup fit to fill these days\. About \d+ of 28 dinners/);
  });

  it("says nothing when the choice fills the days or dinner is not planned", () => {
    expect(notes({ dinnerStyles: ["grain-bowl", "salad-bowl", "soup"] })).not.toContain("other dinners");
    expect(notes({ dinnerStyles: ["soup"], proteinRichDinners: true, mealTypes: ["lunch"] })).not.toContain("other dinners");
  });
});

describe("device plans", () => {
  const library = hydrateAnonLibrary(JSON.parse(JSON.stringify(buildAnonLibraryPayload(data, "test"))));
  const profile = AnonProfileSchema.parse({ protein: { mode: "fixed", grams: 90 } });
  const setup = { personIds: [1], startDate: DATES[0]!, endDate: DATES[6]!, mealTypes: MEALS as ("breakfast" | "lunch" | "dinner" | "snack")[], maxActiveMin: null, pinned: [], prefs: {} };
  const make = (over: object) => {
    const made = generateAnonPlan({ setup: { ...setup, ...over }, profile, library, seed: 3, now: new Date("2026-12-13T10:00:00Z") });
    if (!made.ok) throw new Error(made.error);
    return made.draft;
  };

  it("keeps the dish style in the library payload and the choice in the draft", () => {
    expect(library.candidates.find((c) => c.slug === "fasolada")!.dishStyle).toBe("soup");
    const draft = make({ dinnerStyles: ["soup", "grain-bowl"] });
    expect(draft.setup.dinnerStyles).toEqual(["soup", "grain-bowl"]);
    for (const d of dinners(draft.slots)) expect(d.sides).toBeUndefined();
    expect(draftChoiceNotes(draft, profile, library)).toEqual([]);
    expect(CreatePlanInput.safeParse({ ...setup, dinnerStyles: ["stew"] }).success).toBe(false);
  });

  it("checks, swaps, adds sides and notes gaps on the device", () => {
    const draft = make({ dinnerStyles: ["soup"] });
    const ref = dinners(draft.slots)[0]!;
    const [option] = draftSideOptions(draft, profile, library, ref, null);
    const added = changeDraftSide(draft, profile, library, ref, null, option!.slug);
    if (!added.ok) throw new Error(added.error);
    expect(added.draft.slots.find((s) => s.date === ref.date && s.slot === "dinner")!.sides).toEqual([{ recipeSlug: option!.slug, servings: 1 }]);
    expect(changeDraftSide(draft, profile, library, ref, null, "palak-paneer").ok).toBe(false);
    const other = swapDraftSlot(draft, profile, library, ref, "dal-tadka");
    expect(other.ok && other.draft.slots.find((s) => s.date === ref.date && s.slot === "dinner")!.sides?.length).toBeGreaterThan(0);

    const vegan = AnonProfileSchema.parse({ protein: { mode: "fixed", grams: 90 }, diet: ["vegan"] });
    const short = generateAnonPlan({ setup: { ...setup, dinnerStyles: ["soup"], proteinRichDinners: true }, profile: vegan, library, seed: 3, now: new Date("2026-12-13T10:00:00Z") });
    if (!short.ok) throw new Error(short.error);
    expect(draftChoiceNotes(short.draft, vegan, library)[0]!.text).toMatch(/^7 of 7 dinners are not a soup with at least 25 g protein\./);
    expect(anonFeasibility({ ...setup, dinnerStyles: ["soup"] }, profile, library).ok).toBe(true);
  });
});

describe("wizard draft", () => {
  const base: WizardDraft = {
    personIds: [1], length: "7", start: DATES[0]!, customEnd: DATES[6]!, shoppingDay: null, prepDay: null, meals: ["dinner"],
    prepStyle: "leftovers", weekdayLimit: 20, weekendLimit: 999, diet: null, cuisines: [], dinnerStyles: [], proteinRichDinners: false,
    health: { nutrientDense: true, lowSugar: true, light: true }, pinned: [], prefs: {},
  };

  it("keeps the choice, drops unknown values and reads a draft from before", () => {
    const chosen = { ...base, dinnerStyles: ["soup" as const], proteinRichDinners: true };
    expect(parseDraft(serializeDraft(chosen), base)).toMatchObject({ dinnerStyles: ["soup"], proteinRichDinners: true });
    expect(toCreatePlanInput(chosen)).toMatchObject({ dinnerStyles: ["soup"], proteinRichDinners: true });
    const { dinnerStyles: _s, proteinRichDinners: _p, ...before } = base;
    expect(parseDraft(JSON.stringify({ v: 1, draft: before }), base)).toMatchObject({ dinnerStyles: [], proteinRichDinners: false });
    expect(parseDraft(JSON.stringify({ v: 1, draft: { ...base, dinnerStyles: ["stew", "soup"] } }), base).dinnerStyles).toEqual(["soup"]);
  });
});

describe("recipe list filters", () => {
  const cards = libraryRecipeCards(data);
  const shown = (query: string, def = recipeFilters) => applyFilters(def, cards, parseFilterParams(def, query));

  it("filters by dinner style, any of those chosen, and by protein-rich", () => {
    expect(shown("style=soup").map((r) => r.slug).sort()).toEqual([...STYLED.soup].sort());
    expect(shown("style=soup,salad-bowl")).toHaveLength(STYLED.soup.length + STYLED["salad-bowl"].length);
    const rich = shown("style=grain-bowl&protein=25", anonymousRecipeFilters);
    expect(rich.length).toBeGreaterThan(0);
    expect(rich.every((r) => r.dishStyle === "grain-bowl" && r.proteinG >= 25)).toBe(true);
    expect(applyFilters(recipeFilters, cards, defaultState(recipeFilters)).length).toBeGreaterThan(shown("style=soup").length);
  });
});
