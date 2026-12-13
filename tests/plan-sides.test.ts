import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPlan, getSwapOptions, importAnonymousDraft, previewFeasibility, regeneratePlan, repeatPlan, savePerson, setSkip, swapSlot, toggleLock, getPlanSheet } from "../app/actions";
import { requireMember, actionDenial } from "../lib/auth/access";
import { loadData } from "../lib/data/load";
import { seedDatabase } from "../lib/db/seed";
import * as s from "../lib/db/schema";
import { AnonProfileSchema } from "../lib/plan/anon-draft";
import { swapDraftSlot } from "../lib/plan/anon-edit";
import { draftMeals, generateAnonPlan } from "../lib/plan/anon-generate";
import { hydrateAnonLibrary } from "../lib/plan/anon-library";
import { anonLibrary } from "../lib/server/anon-library";
import { dietProfile } from "../lib/nutrition/diet";
import { getData, getDb } from "../lib/server/context";
import { getPlanExport } from "../lib/server/export";
import { loadNight, mealsOf } from "../lib/server/prep";
import { getPlanView, groceryProgress } from "../lib/server/queries";
import { openDb, type DbHandle } from "./helpers/db";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../lib/auth/access", () => ({ requireMember: vi.fn(), actionDenial: vi.fn() }));
vi.mock("../lib/server/context", () => ({ getDb: vi.fn(), getData: vi.fn() }));

const data = loadData(process.cwd());
const setup = {
  personIds: [1], startDate: "2026-11-02", endDate: "2026-11-08", mealTypes: ["breakfast", "lunch", "dinner"] as ("breakfast" | "lunch" | "dinner")[],
  cuisineBalance: 0.6, maxActiveMin: null, weekdayMaxActiveMin: 15, weekendMaxActiveMin: 30, pinned: [], prefs: {},
};
const profile = {
  id: 1, name: "A", sex: "other" as const, birthDate: "1990-01-01", heightCm: 170, weightKg: 70, activityLevel: "light" as const,
  proteinMode: "fixed" as const, proteinValue: 90, kcalTarget: null, reminderTime: null,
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

async function makePlan(): Promise<number> {
  const result = await createPlan(setup);
  if (!result.ok) throw new Error(result.error);
  return result.planId;
}

describe("the plan's export model on demand", () => {
  it("is what the downloads are built from, and only for a household member", async () => {
    const planId = await makePlan();
    expect(await getPlanSheet(planId)).toEqual({ ok: true, sheet: await getPlanExport(planId) });
    expect(await getPlanSheet(planId + 100)).toEqual({ ok: false, error: "Plan not found" });
    vi.mocked(actionDenial).mockResolvedValue({ ok: false, error: "Sign in before continuing." });
    expect(await getPlanSheet(planId)).toEqual({ ok: false, error: "Sign in before continuing." });
  });
});

describe("repeating a plan", () => {
  it("copies every meal with its own portions and sides", async () => {
    const planId = await makePlan();
    const copied = await repeatPlan(planId, "2026-12-07");
    if (!copied.ok) throw new Error(copied.error);
    const meals = async (id: number) => (await getPlanView(id))!.slots.map((slot) => ({
      slot: slot.slot, recipeSlug: slot.recipeSlug, servings: slot.servings, sides: slot.sides,
    }));
    expect(await meals(copied.planId)).toEqual(await meals(planId));
  });
});

describe("stored sides", () => {
  it("saves sides and limits and reads them back for every consumer", async () => {
    const planId = await makePlan();
    const view = (await getPlanView(planId))!;
    expect(view.input.weekdayMaxActiveMin).toBe(15);
    expect(view.input.weekendMaxActiveMin).toBe(30);
    const sides = view.slots.flatMap((slot) => slot.sides ?? []);
    expect(sides.length).toBeGreaterThan(5);
    expect(view.days.every((d) => d.energyStatus === "met")).toBe(true);

    const sideSlugs = new Set(sides.map((side) => side.recipeSlug));
    expect(mealsOf(view)).toHaveLength(view.slots.length + sides.length);
    const night = await loadNight(view, "2026-11-01");
    expect(night.guide).toBeDefined();
    const sheet = (await getPlanExport(planId))!;
    expect(sheet.meals.filter((m) => m.side)).toHaveLength(sides.length);
    expect(sheet.days.every((d) => d.meals === 3)).toBe(true);
    const listed = sheet.grocery.flatMap((row) => row.usedIn.split(", "));
    for (const slug of sideSlugs) expect(listed).toContain(data.recipes.get(slug)!.name);
    expect((await groceryProgress(view)).left).toBeGreaterThan(0);
  });

  it("keeps a locked meal's sides through a regeneration and drops the rest with their meals", async () => {
    const planId = await makePlan();
    const before = (await getPlanView(planId))!;
    const locked = before.slots.find((slot) => slot.sides?.length)!;
    expect(await toggleLock(planId, locked.id, true)).toEqual({ ok: true });
    expect(await regeneratePlan(planId)).toEqual({ ok: true });
    const after = (await getPlanView(planId))!;
    expect(after.slots.find((slot) => slot.id === locked.id)!.sides).toEqual(locked.sides);
    const stored = await h.db.select({ slotId: s.planSlotSides.planSlotId }).from(s.planSlotSides);
    const ids = new Set(after.slots.map((slot) => slot.id));
    expect(stored.every((row) => ids.has(row.slotId))).toBe(true);
  });

  it("gives a swapped meal sides of its own", async () => {
    const planId = await makePlan();
    const view = (await getPlanView(planId))!;
    const dinner = view.slots.find((slot) => slot.slot === "dinner")!;
    expect(await swapSlot(planId, dinner.id, "dal-tadka")).toEqual({ ok: true });
    const swapped = (await getPlanView(planId))!.slots.find((slot) => slot.id === dinner.id)!;
    expect(swapped.recipeSlug).toBe("dal-tadka");
    expect(swapped.sides?.length).toBeGreaterThan(0);
  });
});

describe("sides with skipped meals and repeated weeks", () => {
  it("copies the sides and the time limits to the repeated week", async () => {
    const planId = await makePlan();
    const before = (await getPlanView(planId))!;
    const result = await repeatPlan(planId, "2026-11-09");
    if (!result.ok) throw new Error(result.error);
    const after = (await getPlanView(result.planId))!;
    expect(after.slots.map((slot) => slot.sides)).toEqual(before.slots.map((slot) => slot.sides));
    expect(after.input.weekdayMaxActiveMin).toBe(15);
    expect(after.input.weekendMaxActiveMin).toBe(30);
  });

  it("lowers the day's energy target for a skipped meal and does not fill the gap elsewhere", async () => {
    const planId = await makePlan();
    const before = (await getPlanView(planId))!;
    const dinner = before.slots.find((slot) => slot.slot === "dinner")!;
    expect(await setSkip(planId, dinner.id, "out")).toEqual({ ok: true });
    const skipped = (await getPlanView(planId))!;
    const day = (view: typeof before) => view.days.find((d) => d.date === dinner.date)!;
    expect(day(skipped).energyTargetKcal).toBeLessThan(day(before).energyTargetKcal * 0.75);
    expect(skipped.warnings.filter((w) => w.type === "energy_gap" && w.date === dinner.date)).toEqual([]);

    expect(await regeneratePlan(planId)).toEqual({ ok: true });
    const again = (await getPlanView(planId))!;
    expect(day(again).kcal).toBeLessThan(day(again).energyTargetKcal * 1.15);
  });

  it("points out a kept meal that a switch turned on later rules out", async () => {
    const planId = await makePlan();
    const before = (await getPlanView(planId))!;
    const dairy = before.slots.find((slot) => !dietProfile(slot.recipeSlug, data.recipes, data.ingredients).vegan)!;
    await savePerson({ ...profile, dietFlags: ["vegan"] });
    const view = (await getPlanView(planId))!;
    expect(view.warnings).toContainEqual({ type: "off_diet", date: dairy.date, slot: dairy.slot, recipeSlug: dairy.recipeSlug });
  });
});

describe("diet switches on the server", () => {
  it("stores them on the profile and keeps them when a save does not mention them", async () => {
    expect((await savePerson({ ...profile, dietFlags: ["vegan", "vegan"] })).ok).toBe(true);
    expect((await savePerson(profile)).ok).toBe(true);
    const [person] = await h.db.select().from(s.people).where(eq(s.people.id, 1));
    expect(person!.dietFlags).toEqual(["vegan"]);
    expect((await savePerson({ ...profile, dietFlags: [] })).ok).toBe(true);
    expect((await h.db.select().from(s.people))[0]!.dietFlags).toEqual([]);
  });

  it("plans, suggests and swaps within them", async () => {
    await savePerson({ ...profile, dietFlags: ["vegan"] });
    const planId = await makePlan();
    const view = (await getPlanView(planId))!;
    const vegan = (slug: string) => dietProfile(slug, data.recipes, data.ingredients).vegan;
    expect(mealsOf(view).every((m) => vegan(m.recipeSlug))).toBe(true);
    const dinner = view.slots.find((slot) => slot.slot === "dinner")!;
    const options = await getSwapOptions(planId, dinner.id);
    expect(options.ok && options.options.every((o) => vegan(o.slug))).toBe(true);
    expect(await swapSlot(planId, dinner.id, "palak-paneer")).toEqual({ ok: false, error: "That recipe does not fit this plan's diet switches." });
    expect((await getPlanView(planId))!.slots.find((slot) => slot.id === dinner.id)!.recipeSlug).toBe(dinner.recipeSlug);
  });
});

describe("diet switches chosen in plan setup", () => {
  const flagsOf = async () => Object.fromEntries((await h.db.select().from(s.people).orderBy(s.people.id)).map((p) => [p.id, p.dietFlags]));
  const addSecond = (dietFlags: string[]) => h.db.insert(s.people).values({
    id: 2, householdId: "a", name: "B", sex: "other", birthDate: "1990-01-01", heightCm: 170, weightKg: 70, activityLevel: "light", proteinTargetG: 80, dietFlags,
  });

  it("saves only what changed to each person, and plans within the whole set", async () => {
    await addSecond(["vegan"]);
    const made = await createPlan({ ...setup, personIds: [1, 2], diet: ["vegan", "no_onion_garlic"] });
    expect(made.ok).toBe(true);
    expect(await flagsOf()).toEqual({ 1: ["no_onion_garlic"], 2: ["no_onion_garlic", "vegan"] });
    const off = await createPlan({ ...setup, personIds: [1, 2], diet: ["no_onion_garlic"] });
    expect(off.ok).toBe(true);
    expect(await flagsOf()).toEqual({ 1: ["no_onion_garlic"], 2: ["no_onion_garlic"] });
  });

  it("does not let a member change another person's switches", async () => {
    await addSecond(["vegan"]);
    vi.mocked(requireMember).mockResolvedValue({ userId: "a", role: "member", personId: 1 });
    await h.db.update(s.householdMembers).set({ role: "member" });
    const planSetup = { ...setup, personIds: [1, 2] };
    expect(await createPlan({ ...planSetup, diet: [] })).toEqual({ ok: false, error: "Only B or an owner can turn off B's diet switches." });
    const made = await createPlan({ ...planSetup, diet: ["vegan", "dairy_free"] });
    if (!made.ok) throw new Error(made.error);
    expect(await flagsOf()).toEqual({ 1: ["dairy_free"], 2: ["vegan"] });
    const view = (await getPlanView(made.planId))!;
    expect(mealsOf(view).every((m) => dietProfile(m.recipeSlug, data.recipes, data.ingredients).vegan)).toBe(true);
  });

  it("leaves the profile's switches alone when no plan can be made", async () => {
    const result = await createPlan({ ...setup, diet: ["vegan"], prefs: { "1": { liked: [], avoided: [...data.ingredients.keys()] } } });
    expect(result).toEqual({ ok: false, error: "No recipes match these choices. Remove an avoided ingredient, turn off a diet switch or relax the time limit." });
    expect((await flagsOf())[1]).toEqual([]);
  });

  it("previews the plan with the switches on screen without saving them", async () => {
    const slots = async (diet?: ("vegan")[]) => {
      const result = await previewFeasibility({ ...setup, healthFocus: { nutrientDense: false, lowSugar: false, light: false }, prepStyle: "variety", ...(diet ? { diet } : {}) });
      if (!result.ok) throw new Error(result.error);
      return result.result.slots.reduce((sum, slot) => sum + slot.eligible, 0);
    };
    expect(await slots(["vegan"])).toBeLessThan(await slots());
    expect((await flagsOf())[1]).toEqual([]);
  });
});

describe("a plan drafted on the device", () => {
  const library = () => hydrateAnonLibrary(JSON.parse(anonLibrary(data).body));
  const anon = AnonProfileSchema.parse({ protein: { mode: "fixed", grams: 90 }, diet: ["vegan"] });
  const draft = () => {
    const { prefs: _prefs, ...rest } = setup;
    void _prefs;
    const result = generateAnonPlan({ setup: { ...rest, prefs: {} }, profile: anon, library: library(), seed: 5, now: new Date() });
    if (!result.ok) throw new Error(result.error);
    return result.draft;
  };

  it("keeps sides in the draft, counts them in groceries and holds swaps to the diet", () => {
    const made = draft();
    const lib = library();
    const sides = made.slots.flatMap((slot) => slot.sides ?? []);
    expect(sides.length).toBeGreaterThan(5);
    expect(draftMeals(made)).toHaveLength(made.slots.length + sides.length);
    const dinner = made.slots.find((slot) => slot.slot === "dinner")!;
    expect(swapDraftSlot(made, anon, lib, dinner, "palak-paneer")).toEqual({ ok: false, error: "That recipe does not fit your diet switches." });
    const swapped = swapDraftSlot(made, anon, lib, dinner, "rajma-masala");
    expect(swapped.ok && swapped.draft.slots.find((slot) => slot.date === dinner.date && slot.slot === "dinner")!.sides?.length).toBeGreaterThan(0);
  });

  it("is saved with the server's own sides", async () => {
    const result = await importAnonymousDraft(draft());
    if (!result.ok) throw new Error(result.error);
    const view = (await getPlanView(result.planId))!;
    expect(view.slots.flatMap((slot) => slot.sides ?? []).length).toBeGreaterThan(5);
  });

  it("adds the switches chosen on the device to the saved profile", async () => {
    const made = draft();
    const result = await importAnonymousDraft({ ...made, setup: { ...made.setup, diet: ["vegan"] } });
    if (!result.ok) throw new Error(result.error);
    expect((await h.db.select().from(s.people))[0]!.dietFlags).toEqual(["vegan"]);
  });
});

describe("the export's weekly shopping", () => {
  it("counts a side in the week it is cooked", async () => {
    const planId = await makePlan();
    const view = (await getPlanView(planId))!;
    const sideOnly = view.slots.flatMap((slot) => slot.sides ?? []).map((side) => side.recipeSlug)
      .find((slug) => !view.slots.some((slot) => slot.recipeSlug === slug))!;
    const sheet = (await getPlanExport(planId))!;
    const rows = sheet.grocery.filter((row) => row.usedIn.split(", ").includes(data.recipes.get(sideOnly)!.name));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.weekG.reduce((sum, g) => sum + g, 0) > 0)).toBe(true);
  });
});
