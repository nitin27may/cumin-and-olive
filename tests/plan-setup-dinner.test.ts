import { beforeEach, describe, expect, it, vi } from "vitest";
import { changeSide, createPlan, getSideOptions, importAnonymousDraft, previewFeasibility, regeneratePlan, repeatPlan, swapSlot } from "../app/actions";
import { actionDenial, requireMember } from "../lib/auth/access";
import { loadData } from "../lib/data/load";
import { seedDatabase } from "../lib/db/seed";
import * as s from "../lib/db/schema";
import { AnonProfileSchema } from "../lib/plan/anon-draft";
import { generateAnonPlan } from "../lib/plan/anon-generate";
import { hydrateAnonLibrary } from "../lib/plan/anon-library";
import { anonLibrary } from "../lib/server/anon-library";
import { getData, getDb } from "../lib/server/context";
import { getPlanView, lastSetup } from "../lib/server/queries";
import { openDb, type DbHandle } from "./helpers/db";
import { STYLED, withDishStyles } from "./helpers/dinner-fixture";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../lib/auth/access", () => ({ requireMember: vi.fn(), actionDenial: vi.fn() }));
vi.mock("../lib/server/context", () => ({ getDb: vi.fn(), getData: vi.fn() }));

const data = withDishStyles(loadData(process.cwd()));
const setup = {
  personIds: [1], startDate: "2026-11-02", endDate: "2026-11-08", mealTypes: ["breakfast", "lunch", "dinner"] as ("breakfast" | "lunch" | "dinner")[],
  maxActiveMin: null, weekendMaxActiveMin: 30, pinned: [], prefs: {}, prepStyle: "variety" as const,
  dinnerStyles: ["soup" as const, "grain-bowl" as const], proteinRichDinners: false,
};
let h: DbHandle;

beforeEach(async () => {
  h = await openDb();
  await seedDatabase(h.db, data);
  await h.db.insert(s.households).values([{ id: "a", name: "First" }]);
  await h.db.insert(s.people).values([
    { id: 1, householdId: "a", name: "A", sex: "other", birthDate: "1990-01-01", heightCm: 170, weightKg: 70, activityLevel: "light", proteinTargetG: 90, dietFlags: [] },
  ]);
  await h.db.insert(s.authUsers).values([{ id: "a", name: "a", email: "a@example.test", emailVerified: true }]);
  await h.db.insert(s.householdMembers).values([{ householdId: "a", userId: "a", personId: 1, role: "owner" as const }]);
  vi.mocked(getDb).mockResolvedValue(h.db);
  vi.mocked(getData).mockReturnValue(data);
  vi.mocked(actionDenial).mockResolvedValue(null);
  vi.mocked(requireMember).mockResolvedValue({ userId: "a", role: "owner", personId: 1 });
});

const dinnersOf = async (planId: number) => (await getPlanView(planId))!.slots.filter((slot) => slot.slot === "dinner");
const styleOf = (slug: string) => data.recipes.get(slug)!.dish_style;

async function plan(over: Partial<Parameters<typeof createPlan>[0]> = {}): Promise<number> {
  const made = await createPlan({ ...setup, ...over });
  if (!made.ok) throw new Error(made.error);
  return made.planId;
}

describe("stored dinner choice", () => {
  it("is saved, read back and kept by regenerating and repeating", async () => {
    const planId = await plan();
    const [row] = await h.db.select().from(s.planSetups);
    expect([row!.dinnerStyles, row!.proteinRichDinners]).toEqual([["grain-bowl", "soup"], false]);
    expect((await getPlanView(planId))!.input.dinner).toEqual({ styles: ["grain-bowl", "soup"], proteinRich: false });
    expect((await lastSetup())!.dinner).toEqual({ styles: ["grain-bowl", "soup"], proteinRich: false });
    const copied = await repeatPlan(planId, "2026-12-07");
    if (!copied.ok) throw new Error(copied.error);
    expect((await getPlanView(copied.planId))!.input.dinner).toEqual({ styles: ["grain-bowl", "soup"], proteinRich: false });
    expect(await regeneratePlan(planId)).toEqual({ ok: true });
    for (const dinner of await dinnersOf(planId)) {
      expect(styleOf(dinner.recipeSlug)).toBeDefined();
      expect(dinner.sides).toEqual([]);
    }
  });

  it("reads a setup with no dinner columns as any dinner", async () => {
    const planId = await plan({ dinnerStyles: undefined, proteinRichDinners: undefined });
    await h.db.update(s.planSetups).set({ dinnerStyles: null, proteinRichDinners: null });
    expect((await getPlanView(planId))!.input.dinner).toEqual({ styles: [], proteinRich: false });
  });

  it("adds a side by hand, and gives a swapped dinner the plate its dish calls for", async () => {
    const planId = await plan();
    const dinner = (await dinnersOf(planId))[0]!;
    const found = await getSideOptions(planId, dinner.id, null);
    if (!found.ok || !found.options[0]) throw new Error("Nothing to add.");
    const side = found.options[0].slug;
    expect((await changeSide(planId, dinner.id, null, "palak-paneer")).ok).toBe(false);
    expect((await changeSide(planId, dinner.id, null, null)).ok).toBe(false);
    expect(await changeSide(planId, dinner.id, null, side)).toEqual({ ok: true });
    expect((await dinnersOf(planId))[0]!.sides).toEqual([{ recipeSlug: side, servings: { "1": 1 } }]);
    expect((await changeSide(planId, dinner.id, null, side)).ok).toBe(false);

    expect(await swapSlot(planId, dinner.id, "dal-tadka")).toEqual({ ok: true });
    expect((await dinnersOf(planId))[0]!.sides!.length).toBeGreaterThan(0);
    expect(await swapSlot(planId, dinner.id, STYLED.soup[1]!)).toEqual({ ok: true });
    expect((await dinnersOf(planId))[0]!.sides).toEqual([]);
  });

  it("is checked before a plan is made", async () => {
    const result = await previewFeasibility({ ...setup, dinnerStyles: ["soup"], proteinRichDinners: true, diet: ["vegan"], healthFocus: { nutrientDense: false, lowSugar: false, light: false } });
    expect(result.ok && result.result.notes.join(" ")).toContain("No dinner recipe that is a soup with at least 25 g protein fits your choices.");
  });

  it("comes with a device plan into the account", async () => {
    const library = hydrateAnonLibrary(JSON.parse(anonLibrary(data).body));
    const anon = AnonProfileSchema.parse({ protein: { mode: "fixed", grams: 90 } });
    const made = generateAnonPlan({ setup: { ...setup, proteinRichDinners: true }, profile: anon, library, seed: 5, now: new Date() });
    if (!made.ok) throw new Error(made.error);
    const saved = await importAnonymousDraft(made.draft);
    if (!saved.ok) throw new Error(saved.error);
    const view = (await getPlanView(saved.planId))!;
    expect(view.input.dinner).toEqual({ styles: ["grain-bowl", "soup"], proteinRich: true });
    for (const dinner of view.slots.filter((slot) => slot.slot === "dinner" && styleOf(slot.recipeSlug))) expect(dinner.sides).toEqual([]);
  });
});
