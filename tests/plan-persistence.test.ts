import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openDb } from "./helpers/db";
import type { DbHandle } from "./helpers/db";
import * as s from "../lib/db/schema";
import type { PlannedSlot } from "../lib/planner/types";
import { insertSides, persistIngredientPreferences, persistNewPlan, persistPlanDeletion, persistRegeneratedPlan } from "../lib/server/plan-persistence";

let h: DbHandle;
let personId: number;
let habitId: number;
let recipes: Map<string, number>;
const setup = {
  personIds: [] as number[], startDate: "2026-11-02", endDate: "2026-11-08", mealTypes: ["dinner"],
  cuisineBalance: 0.5, maxActiveMin: null, healthFocus: { nutrientDense: true, lowSugar: true, light: true },
  prepStyle: "leftovers" as const, createdAt: "2026-11-01T12:00:00.000Z",
};
const slot = (recipeSlug = "fixture", locked = false, date = "2026-11-02"): PlannedSlot => ({
  recipeSlug, date, slot: "dinner", servings: { [personId]: 1.5 }, locked, reasons: [], isLeftover: false,
});
const create = (slots: PlannedSlot[] = [slot()]) => persistNewPlan(h.db, {
  setup: { ...setup, personIds: [personId] }, seed: 1, slots, recipeIds: recipes,
  routines: [{ planId: 0, personId, habitId, days: [1, 2], timeOfDay: "morning", servings: 1 }],
});

beforeEach(async () => {
  h = await openDb();
  const [person] = await h.db.insert(s.people).values({
    name: "Persistence fixture", sex: "other", birthDate: "2000-01-01", heightCm: 170, weightKg: 70,
    activityLevel: "light", dietFlags: [],
  }).returning({ id: s.people.id });
  personId = person!.id;
  const [habit] = await h.db.insert(s.habits).values({
    slug: "fixture", title: "Fixture", category: "test", evidenceGrade: "practical", evidenceNote: "Fixture", defaultOn: false,
  }).returning({ id: s.habits.id });
  habitId = habit!.id;
  const [recipe] = await h.db.insert(s.recipes).values({
    slug: "fixture", name: "Fixture", kind: "recipe", family: "test", mealSlots: ["dinner"], cuisine: "test",
    isIndian: false, servings: 1, prepMin: 0, activeMin: 0, totalMin: 0, equipment: [], tags: [], fridgeDays: 1,
  }).returning({ id: s.recipes.id });
  recipes = new Map([["fixture", recipe!.id]]);
});
afterEach(() => h.close());

describe("atomic plan persistence", () => {
  it.each(["plan_setups", "plans", "plan_routines", "plan_slots", "plan_slot_portions"])("rolls back creation if %s fails", async (table) => {
    await h.failWrite(table, "insert", "fail_insert");
    await expect(create()).rejects.toThrow();
    for (const target of [s.planSetups, s.plans, s.planRoutines, s.planSlots, s.planSlotPortions]) {
      expect(await h.db.select().from(target)).toEqual([]);
    }
    await h.dropFailure(table, "fail_insert");
    expect(await create()).toBeGreaterThan(0);
  });

  it("stores setup, routine snapshot, slots and portions together", async () => {
    const planId = await create([{ ...slot(), isLeftover: true }]);
    expect(await h.db.select().from(s.planSetups)).toHaveLength(1);
    expect(await h.db.select().from(s.planRoutines)).toMatchObject([{ planId, personId, habitId }]);
    expect(await h.db.select().from(s.planSlots)).toMatchObject([{ planId, isLeftover: true }]);
    expect(await h.db.select().from(s.planSlotPortions)).toMatchObject([{ personId, servings: 1.5 }]);
  });

  const side = (recipeSlug = "fixture") => ({ recipeSlug, servings: { [personId]: 0.5 } });

  it("stores a meal's sides, keeps them on a locked meal and replaces the rest with their meals", async () => {
    const locked = { ...slot("fixture", true), sides: [side()] };
    const planId = await create([locked, { ...slot("fixture", false, "2026-11-03"), sides: [side()] }]);
    expect(await h.db.select().from(s.planSlotSides)).toHaveLength(2);
    await persistRegeneratedPlan(h.db, planId, 2, [locked, slot("fixture", false, "2026-11-03")], recipes);
    expect(await h.db.select().from(s.planSlotSides)).toMatchObject([{ personId, servings: 0.5 }]);
  });

  it("keeps each meal's portions and sides with it, in a fixed number of inserts", async () => {
    const dates = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 2).padStart(2, "0")}`);
    const meals = dates.map((date, i) => ({ ...slot("fixture", false, date), servings: { [personId]: i + 1 }, sides: [{ recipeSlug: "fixture", servings: { [personId]: (i + 1) / 10 } }] }));
    await h.client.exec(`CREATE TABLE statements (name text);
      CREATE FUNCTION count_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO statements VALUES (TG_TABLE_NAME); RETURN NULL; END $$;
      CREATE TRIGGER a AFTER INSERT ON plan_slots EXECUTE FUNCTION count_insert();
      CREATE TRIGGER b AFTER INSERT ON plan_slot_portions EXECUTE FUNCTION count_insert();
      CREATE TRIGGER c AFTER INSERT ON plan_slot_sides EXECUTE FUNCTION count_insert();`);
    await create(meals);
    expect((await h.client.query("select name from statements")).rows).toHaveLength(3);
    const stored = await h.db.select().from(s.planSlots);
    const portions = await h.db.select().from(s.planSlotPortions);
    const sides = await h.db.select().from(s.planSlotSides);
    expect(stored).toHaveLength(14);
    for (const [i, date] of dates.entries()) {
      const id = stored.find((row) => row.date === date)!.id;
      expect(portions.filter((p) => p.planSlotId === id).map((p) => p.servings), date).toEqual([i + 1]);
      expect(sides.filter((x) => x.planSlotId === id).map((x) => x.servings), date).toEqual([(i + 1) / 10]);
    }
  });

  it("saves a plan with nothing to add to it, and clears preferences with an empty choice", async () => {
    const planId = await persistNewPlan(h.db, { setup: { ...setup, personIds: [personId] }, seed: 1, slots: [], recipeIds: recipes, routines: [] });
    expect(await h.db.select().from(s.planSlots)).toEqual([]);
    expect(await h.db.select().from(s.planRoutines)).toEqual([]);
    await persistRegeneratedPlan(h.db, planId, 2, [{ ...slot(), servings: {} }], recipes);
    expect(await h.db.select().from(s.planSlots)).toHaveLength(1);
    expect(await h.db.select().from(s.planSlotPortions)).toEqual([]);
    await insertSides(h.db, 1, [], recipes);
    await persistIngredientPreferences(h.db, personId, []);
    expect(await h.db.select().from(s.preferences)).toEqual([]);
  });

  it("saves nothing when a side cannot be saved", async () => {
    await expect(create([{ ...slot(), sides: [side("missing")] }])).rejects.toThrow('recipe "missing" is missing');
    await h.failWrite("plan_slot_sides", "insert", "fail_side");
    await expect(create([{ ...slot(), sides: [side()] }])).rejects.toThrow();
    expect(await h.db.select().from(s.plans)).toEqual([]);
    expect(await h.db.select().from(s.planSlots)).toEqual([]);
  });

  it("rolls back the entire new plan rather than silently skipping an unknown recipe", async () => {
    await expect(create([slot(), slot("missing")])).rejects.toThrow('recipe "missing" is missing');
    for (const table of [s.planSetups, s.plans, s.planRoutines, s.planSlots, s.planSlotPortions]) {
      expect(await h.db.select().from(table)).toEqual([]);
    }
  });

  it("rolls back earlier inserted meals when a later portion violates a foreign key", async () => {
    await expect(create([slot(), { ...slot(), servings: { 999999: 1 } }])).rejects.toThrow();
    expect(await h.db.select().from(s.plans)).toEqual([]);
    expect(await h.db.select().from(s.planSetups)).toEqual([]);
    expect(await h.db.select().from(s.planSlotPortions)).toEqual([]);
    expect(await h.db.select().from(s.planRoutines)).toEqual([]);
  });

  it("retains the original meals and seed when regeneration fails", async () => {
    const id = await create();
    const before = await h.db.select().from(s.planSlots);
    const portions = await h.db.select().from(s.planSlotPortions);
    await expect(persistRegeneratedPlan(h.db, id, 2, [slot(), slot("missing")], recipes)).rejects.toThrow("missing");
    expect(await h.db.select().from(s.planSlots)).toEqual(before);
    expect(await h.db.select().from(s.planSlotPortions)).toEqual(portions);
    expect(await h.db.select().from(s.plans)).toMatchObject([{ seed: 1 }]);
  });

  it("replaces unlocked meals and portions but preserves locked meals and routine snapshots", async () => {
    const id = await create([slot("fixture", true), slot("fixture", false, "2026-11-03")]);
    const [locked] = await h.db.select().from(s.planSlots).where(eq(s.planSlots.locked, true));
    const routines = await h.db.select().from(s.planRoutines);
    await persistRegeneratedPlan(h.db, id, 2, [slot("fixture", true), { ...slot("fixture", false, "2026-11-04"), servings: { [personId]: 2 } }], recipes);
    expect(await h.db.select().from(s.planSlots).where(eq(s.planSlots.locked, true))).toEqual([locked]);
    expect(await h.db.select().from(s.planSlots).where(eq(s.planSlots.locked, false))).toMatchObject([{ date: "2026-11-04" }]);
    expect(await h.db.select().from(s.planSlotPortions)).toHaveLength(2);
    expect(await h.db.select().from(s.planRoutines)).toEqual(routines);
    expect(await h.db.select().from(s.plans)).toMatchObject([{ seed: 2 }]);
  });

  it.each([
    ["delete", "plan_slots"],
    ["insert", "plan_slots"],
    ["insert", "plan_slot_portions"],
    ["update", "plans"],
  ])("restores the entire original plan if regeneration fails on %s %s", async (operation, table) => {
    const id = await create([slot("fixture", true), slot("fixture", false, "2026-11-03")]);
    const before = {
      plans: await h.db.select().from(s.plans),
      slots: await h.db.select().from(s.planSlots),
      portions: await h.db.select().from(s.planSlotPortions),
      routines: await h.db.select().from(s.planRoutines),
    };
    await h.failWrite(table!, operation!, "fail_regenerate");
    await expect(persistRegeneratedPlan(h.db, id, 2, [slot("fixture", false, "2026-11-04")], recipes)).rejects.toThrow();
    expect(await h.db.select().from(s.plans)).toEqual(before.plans);
    expect(await h.db.select().from(s.planSlots)).toEqual(before.slots);
    expect(await h.db.select().from(s.planSlotPortions)).toEqual(before.portions);
    expect(await h.db.select().from(s.planRoutines)).toEqual(before.routines);
  });

  it("isolates regeneration from another plan, including portions and routine snapshots", async () => {
    const id = await create();
    const other = await create([slot("fixture", false, "2026-11-05")]);
    const otherSlots = await h.db.select().from(s.planSlots).where(eq(s.planSlots.planId, other));
    const otherPortions = await h.db.select().from(s.planSlotPortions).where(eq(s.planSlotPortions.planSlotId, otherSlots[0]!.id));
    await persistRegeneratedPlan(h.db, id, 2, [slot("fixture", false, "2026-11-04")], recipes);
    expect(await h.db.select().from(s.planSlots).where(eq(s.planSlots.planId, other))).toEqual(otherSlots);
    expect(await h.db.select().from(s.planSlotPortions).where(eq(s.planSlotPortions.planSlotId, otherSlots[0]!.id))).toEqual(otherPortions);
    expect(await h.db.select().from(s.plans).where(eq(s.plans.id, other))).toMatchObject([{ seed: 1 }]);
    expect(await h.db.select().from(s.planRoutines).where(eq(s.planRoutines.planId, other))).toHaveLength(1);
  });

  it("persists all household portions and defaults an omitted leftover flag to false", async () => {
    const [second] = await h.db.insert(s.people).values({
      name: "Second fixture", sex: "other", birthDate: "2000-01-01", heightCm: 170, weightKg: 70,
      activityLevel: "light", dietFlags: [],
    }).returning({ id: s.people.id });
    const input = slot();
    delete input.isLeftover;
    input.servings[String(second!.id)] = 0.75;
    await create([input]);
    expect(await h.db.select().from(s.planSlotPortions)).toMatchObject([
      { personId, servings: 1.5 }, { personId: second!.id, servings: 0.75 },
    ]);
    expect(await h.db.select().from(s.planSlots)).toMatchObject([{ isLeftover: false }]);
  });

  it("supports plans without routines and all-locked regeneration", async () => {
    const id = await persistNewPlan(h.db, {
      setup: { ...setup, personIds: [personId] }, seed: 1, slots: [slot("fixture", true)], routines: [], recipeIds: recipes,
    });
    const before = await h.db.select().from(s.planSlots);
    await persistRegeneratedPlan(h.db, id, 2, [slot("fixture", true)], recipes);
    expect(await h.db.select().from(s.planSlots)).toEqual(before);
    expect(await h.db.select().from(s.planRoutines)).toEqual([]);
    expect(await h.db.select().from(s.planSlotPortions)).toHaveLength(1);
  });

  it("refreshes the leftover flag of a locked meal without rewriting it", async () => {
    const id = await create([{ ...slot("fixture", true), isLeftover: true }]);
    const [before] = await h.db.select().from(s.planSlots);
    await persistRegeneratedPlan(h.db, id, 2, [slot("fixture", true)], recipes);
    expect(await h.db.select().from(s.planSlots)).toEqual([{ ...before!, isLeftover: false }]);
    // An omitted flag means cooked, the same as for new meals.
    await persistRegeneratedPlan(h.db, id, 3, [{ ...slot("fixture", true), isLeftover: true }], recipes);
    await persistRegeneratedPlan(h.db, id, 4, [{ ...slot("fixture", true), isLeftover: undefined }], recipes);
    expect((await h.db.select().from(s.planSlots))[0]!.isLeftover).toBe(false);
  });

  it("stores only the warnings that cannot be worked out again, on creation and regeneration", async () => {
    const id = await persistNewPlan(h.db, {
      setup: { ...setup, personIds: [personId] }, seed: 1, slots: [slot()], routines: [], recipeIds: recipes,
      warnings: [
        { type: "few_options", date: "2026-11-02", slot: "dinner", options: 1 },
        { type: "pinned_unplaced", recipeSlug: "fixture" },
      ],
    });
    const stored = async () => (await h.db.select().from(s.plans).where(eq(s.plans.id, id)))[0]!.warnings;
    expect(await stored()).toEqual([{ date: "2026-11-02", slot: "dinner", options: 1 }]);
    await persistRegeneratedPlan(h.db, id, 2, [slot()], recipes, [{ type: "few_options", date: "2026-11-03", slot: "dinner", options: 0 }]);
    expect(await stored()).toEqual([{ date: "2026-11-03", slot: "dinner", options: 0 }]);
    await persistRegeneratedPlan(h.db, id, 3, [slot()], recipes);
    expect(await stored()).toEqual([]);
  });

  it("refuses regeneration after a plan was removed", async () => {
    await expect(persistRegeneratedPlan(h.db, 9999, 2, [], recipes)).rejects.toThrow("no longer exists");
  });

  it("deletes the plan, its setup and dependent rows, but not other plans", async () => {
    const id = await create();
    const other = await create();
    await persistPlanDeletion(h.db, id);
    expect(await h.db.select().from(s.plans)).toMatchObject([{ id: other }]);
    expect(await h.db.select().from(s.planSetups)).toHaveLength(1);
    expect(await h.db.select().from(s.planSlots)).toMatchObject([{ planId: other }]);
    expect(await h.db.select().from(s.planSlotPortions)).toHaveLength(1);
    expect(await h.db.select().from(s.planRoutines)).toMatchObject([{ planId: other }]);
    await persistPlanDeletion(h.db, id);
    expect(await h.db.select().from(s.plans)).toHaveLength(1);
  });

  it("rolls back deletion and dependent cascades if removing the setup fails", async () => {
    const id = await create();
    const before = {
      plans: await h.db.select().from(s.plans), slots: await h.db.select().from(s.planSlots),
      portions: await h.db.select().from(s.planSlotPortions), routines: await h.db.select().from(s.planRoutines),
    };
    await h.failWrite("plan_setups", "delete", "fail_delete");
    await expect(persistPlanDeletion(h.db, id)).rejects.toThrow();
    expect(await h.db.select().from(s.plans)).toEqual(before.plans);
    expect(await h.db.select().from(s.planSlots)).toEqual(before.slots);
    expect(await h.db.select().from(s.planSlotPortions)).toEqual(before.portions);
    expect(await h.db.select().from(s.planRoutines)).toEqual(before.routines);
  });

  it("replaces like/avoid preferences without removing pins or other people's choices", async () => {
    const [ingredient] = await h.db.insert(s.ingredients).values({
      slug: "fixture", name: "Fixture", state: "ready", aliases: [], kcal: 1, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0,
      source: "CNF", sourceId: "fixture", aisle: "test", whereToBuy: [], isPantryStaple: false, containsOnionGarlic: false, isDairy: false,
    }).returning({ id: s.ingredients.id });
    const [other] = await h.db.insert(s.people).values({
      name: "Other fixture", sex: "other", birthDate: "2000-01-01", heightCm: 170, weightKg: 70, activityLevel: "light", dietFlags: [],
    }).returning({ id: s.people.id });
    await h.db.insert(s.preferences).values([
      { personId, recipeId: recipes.get("fixture")!, kind: "pin" },
      { personId, ingredientId: ingredient!.id, kind: "like" },
      { personId: other!.id, ingredientId: ingredient!.id, kind: "like" },
    ]);
    await persistIngredientPreferences(h.db, personId, [{ ingredientId: ingredient!.id, kind: "avoid" }]);
    expect(await h.db.select().from(s.preferences).where(eq(s.preferences.personId, personId))).toMatchObject([
      { kind: "pin" }, { kind: "avoid" },
    ]);
    expect(await h.db.select().from(s.preferences).where(eq(s.preferences.personId, other!.id))).toMatchObject([{ kind: "like" }]);
    await persistIngredientPreferences(h.db, personId, []);
    expect(await h.db.select().from(s.preferences).where(eq(s.preferences.personId, personId))).toMatchObject([{ kind: "pin" }]);
  });

  it("preserves prior preferences if an insert fails after deletion", async () => {
    await h.db.insert(s.preferences).values({ personId, recipeId: recipes.get("fixture")!, kind: "like" });
    const before = await h.db.select().from(s.preferences);
    await expect(persistIngredientPreferences(h.db, personId, [{ ingredientId: 999999, kind: "avoid" }])).rejects.toThrow();
    expect(await h.db.select().from(s.preferences)).toEqual(before);
  });
});
