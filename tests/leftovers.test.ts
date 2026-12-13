import { describe, expect, it } from "vitest";
import { leftoverChanges, type LeftoverMeal } from "../lib/planner/leftovers";
import type { Candidate, PersonTarget } from "../lib/planner/types";

const candidate = (over: Partial<Candidate> = {}): Candidate => ({ slug: "new", banned: false, fridgeDays: 3, batchFriendly: true, ingredients: new Set(), ...over }) as Candidate;
const people = [{ avoided: new Set(["paneer"]) } as unknown as PersonTarget];
const meal = (date: string, slot: string, over: Partial<LeftoverMeal> = {}): LeftoverMeal => ({ date, slot, recipeSlug: "old", locked: false, ...over });

describe("meals that follow a swapped meal", () => {
  const dinner = { date: "2026-11-02", slot: "dinner" };
  const pair = (lunch: Partial<LeftoverMeal> = {}) => [meal("2026-11-02", "dinner"), meal("2026-11-03", "lunch", { isLeftover: true, ...lunch })];

  it("moves tomorrow's leftover lunch to the new dinner", () => {
    expect(leftoverChanges(pair(), dinner, candidate(), people)).toEqual([{ date: "2026-11-03", slot: "lunch", recipeSlug: "new", isLeftover: true }]);
  });

  it("keeps the old lunch and cooks it when the new dinner does not keep, is disliked or the lunch is locked", () => {
    const cooked = [{ date: "2026-11-03", slot: "lunch", recipeSlug: "old", isLeftover: false }];
    expect(leftoverChanges(pair(), dinner, candidate({ fridgeDays: 1 }), people)).toEqual(cooked);
    expect(leftoverChanges(pair(), dinner, candidate({ ingredients: new Set(["paneer"]) }), people)).toEqual(cooked);
    expect(leftoverChanges(pair({ locked: true }), dinner, candidate(), people)).toEqual(cooked);
  });

  it("leaves other meals alone", () => {
    expect(leftoverChanges(pair({ isLeftover: false }), dinner, candidate(), people)).toEqual([]);
    expect(leftoverChanges(pair(), dinner, candidate({ slug: "old" }), people)).toEqual([]);
    expect(leftoverChanges(pair(), { date: "2026-11-03", slot: "lunch" }, candidate(), people)).toEqual([]);
  });

  const run = (third: Partial<LeftoverMeal> = {}) => [
    meal("2026-11-02", "lunch"), meal("2026-11-03", "lunch", { isLeftover: true }), meal("2026-11-04", "lunch", { isLeftover: true, ...third }),
  ];
  const first = { date: "2026-11-02", slot: "lunch" };

  it("moves a batch run to the new recipe, up to the first locked day, which becomes the cook", () => {
    expect(leftoverChanges(run(), first, candidate(), people).map((c) => [c.date, c.recipeSlug, c.isLeftover])).toEqual([["2026-11-03", "new", true], ["2026-11-04", "new", true]]);
    expect(leftoverChanges(run({ locked: true }), first, candidate(), people).map((c) => [c.date, c.recipeSlug, c.isLeftover])).toEqual([["2026-11-03", "new", true], ["2026-11-04", "old", false]]);
  });

  it("cooks the next day of a run when the new recipe cannot be batched", () => {
    expect(leftoverChanges(run(), first, candidate({ batchFriendly: false }), people)).toEqual([{ date: "2026-11-03", slot: "lunch", recipeSlug: "old", isLeftover: false }]);
  });

  it("cooks everything that depended on a skipped meal", () => {
    expect(leftoverChanges(pair(), dinner, null, people)).toEqual([{ date: "2026-11-03", slot: "lunch", recipeSlug: "old", isLeftover: false }]);
    expect(leftoverChanges(run(), first, null, people)).toEqual([{ date: "2026-11-03", slot: "lunch", recipeSlug: "old", isLeftover: false }]);
  });
});
