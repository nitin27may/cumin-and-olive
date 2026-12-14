"use server";

import path from "node:path";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import * as s from "@/lib/db/schema";
import { FeedbackInput, writePersonalRecipeFeedback } from "@/lib/human/personal-feedback";
import type { LinkInput } from "@/lib/links/types";
import { addRecipePhotoChecked, makeCoverChecked, removePhotoChecked } from "@/lib/server/photo-actions";
import { addLinkChecked, moveLinkChecked, removeLinkChecked, updateLinkChecked } from "@/lib/server/link-actions";
import type { PartMode } from "@/lib/parts/mode";
import { datesBetween } from "@/lib/planner/dates";
import { computeFeasibility } from "@/lib/planner/feasibility";
import type { FeasibilityInput, FeasibilityResult, PlanStep } from "@/lib/planner/feasibility-types";
import { catalogByHabit, getRoutineCatalog } from "@/lib/routines/catalog";
import type { IsoWeekday, TimeOfDay } from "@/lib/routines/types";
import { planRoutineRowsFor, savePersonRoutine } from "@/lib/server/routine-state";
import { loadNight } from "@/lib/server/prep";
import { getPlanExport } from "@/lib/server/export";
import type { PlanExport } from "@/lib/export/model";
import { generatePlan, suggestSwaps } from "@/lib/planner/generate";
import { setupCuisines } from "@/lib/planner/cuisine";
import { dinnerChoice } from "@/lib/planner/dinner-style";
import { composeChanged } from "@/lib/planner/compose";
import { sideAdditions, sideAlternatives, sideChanges } from "@/lib/planner/sides";
import { applyDietChange, dietAllows, dietFlagsOf, planDiet } from "@/lib/planner/diet";
import { leftoverChanges } from "@/lib/planner/leftovers";
import { insertSides } from "@/lib/server/plan-persistence";
import { swapReason } from "@/lib/planner/swap-reason";
import { repeatHouseholdPlan } from "@/lib/server/plan-repeat";
import type { GeneratedPlan, Slot } from "@/lib/planner/types";
import { PlanSetupSchema } from "@/lib/schemas";
import { CreatePlanInput } from "@/lib/plan/create-plan-input";
import { AnonDraftSchema, ANON_PERSON_ID, isDraftExpired, parsePendingIntent, type AnonDraft } from "@/lib/plan/anon-draft";
import { importDraftPlan } from "@/lib/server/anon-import";
import { currentLibraryVersion } from "@/lib/server/anon-library";
import { replayIntent, type ReplayResult } from "@/lib/server/pending-intent";
import { PersonInput, type PersonInputData } from "@/lib/schemas/person";
import { getData, getDb } from "@/lib/server/context";
import { getBlobStore } from "@/lib/blob";
import { photoWritesEnabled } from "@/lib/blob/config";
import { backupBeforeReset, CONFIRM_WORD, NEEDS_TYPED_CONFIRM, RESET_SCOPES, ResetUnavailableError } from "@/lib/server/reset";
import { resetHouseholdData, ResetPhotoCleanupError } from "@/lib/server/household-reset";
import type { ResetScope } from "@/lib/server/reset";
import { writePartMode } from "@/lib/server/part-state";
import { writePlanStep } from "@/lib/server/plan-progress";
import { rateLimitMessage } from "@/lib/server/rate-limit";
import { changeHouseholdDefaultView, VIEW_LISTS } from "@/lib/server/saved-views";
import { getCandidates, getPlanView, getPrefs, householdToday, ingredientIds, recipeIds, toPersonTarget } from "@/lib/server/queries";
import { adoptBrowserDefaults, saveHouseholdSettings } from "@/lib/server/household-settings";
import { HouseholdSettingsInput } from "@/lib/household/settings";
import { actionDenial, requireMember } from "@/lib/auth/access";
import { manualItemExists, slotBelongsToPlan } from "@/lib/server/plan-access";
import { requireHouseholdProfile, memberHouseholdAccess, type HouseholdAccess } from "@/lib/auth/household-access";
import { HouseholdAccessError } from "@/lib/auth/household";
import {
  deleteHouseholdPerson, householdPeople, persistHouseholdPlan, saveHouseholdPerson, saveHouseholdPreferences,
  deleteHouseholdPlan, mutateHouseholdPlan, mutateHouseholdPerson, mutateHouseholdState, regenerateHouseholdPlan,
 saveHouseholdDiet,
} from "@/lib/server/household-plans";
import type { Db } from "@/lib/db/client";
import type { PhotoWriteScope } from "@/lib/human/photos";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

async function householdContext(): Promise<Result<{ db: Db; access: HouseholdAccess }>> {
  try {
    const member = await requireMember();
    const db = await getDb();
    return { ok: true, db, access: await memberHouseholdAccess(db, member) };
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

async function planMutation<T = object>(
  planId: number, write: (db: Db, access: HouseholdAccess) => Promise<Result<NoInfer<T>>>,
): Promise<Result<T>> {
  if (!Number.isSafeInteger(planId) || planId <= 0) return fail("Plan not found.");
  const context = await householdContext();
  if (!context.ok) return context;
  const { db, access } = context;
  try {
    return await mutateHouseholdPlan(db, access, planId, (tx) => write(tx, access));
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

function refresh(planId?: number) {
  revalidatePath("/", "layout");
  if (planId) revalidatePath(`/plan/${planId}`);
}

async function personMutation(personId: number, write: (db: Db) => Promise<Result>): Promise<Result> {
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    return await mutateHouseholdPerson(context.db, context.access, personId, write);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

async function householdMutation<T>(
  write: (db: Db, access: HouseholdAccess) => Promise<Result<NoInfer<T>>>,
): Promise<Result<T>> {
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    return await mutateHouseholdState(context.db, context.access, (tx) => write(tx, context.access));
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

async function photoMutation<T>(
  write: (db: Db, scope: PhotoWriteScope & { personId: number | null }) => Promise<Result<NoInfer<T>>>,
): Promise<Result<T>> {
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    requireHouseholdProfile(context.access);
    return await write(context.db, {
      householdId: context.access.householdId, personId: context.access.personId,
      commit: (work) => mutateHouseholdState(context.db, context.access, work),
    });
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

// ---------- Profiles ----------

export type { PersonInputData } from "@/lib/schemas/person";

export async function savePerson(input: PersonInputData): Promise<Result<{ id: number }>> {
  const denied = await actionDenial(input?.id === undefined ? "owner" : { personId: input.id });
  if (denied) return denied;
  const parsed = PersonInput.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fields[key]) fields[key] = issue.message;
    }
    const count = Object.keys(fields).length;
    return { ok: false, error: count === 1 ? "Fix the field marked below." : `Fix the ${count} fields marked below.`, fields };
  }
  const db = await getDb();
  try {
    const member = await requireMember();
    const access = await memberHouseholdAccess(db, member);
    const saved = await saveHouseholdPerson(db, access, parsed.data);
    refresh();
    return { ok: true, ...saved };
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

export async function deletePerson(id: number): Promise<Result> {
  const denied = await actionDenial("owner");
  if (denied) return denied;
  const db = await getDb();
  try {
    const member = await requireMember();
    const access = await memberHouseholdAccess(db, member);
    await deleteHouseholdPerson(db, access, id);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  refresh();
  return { ok: true };
}

// ---------- Plan creation ----------

export type CreatePlanData = z.input<typeof CreatePlanInput>;

async function savePrefs(db: Db, access: HouseholdAccess, personId: number, liked: string[], avoided: string[]) {
  const ids = await ingredientIds();
  const rows = [
    ...liked.filter((l) => !avoided.includes(l)).map((slug) => ({ personId, ingredientId: ids.bySlug.get(slug), kind: "like" as const })),
    ...avoided.map((slug) => ({ personId, ingredientId: ids.bySlug.get(slug), kind: "avoid" as const })),
  ].filter((r) => r.ingredientId !== undefined);
  await saveHouseholdPreferences(db, access, personId, rows.map((r) => ({ ingredientId: r.ingredientId!, kind: r.kind })));
}

export async function createPlan(input: CreatePlanData): Promise<Result<{ planId: number; gaps: number }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = CreatePlanInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the plan setup");
  const v = parsed.data;

  const setupCheck = PlanSetupSchema.safeParse({
    person_ids: v.personIds.map(String),
    start_date: v.startDate,
    end_date: v.endDate,
    meal_types: v.mealTypes,
    max_active_min: v.maxActiveMin ?? undefined,
    pinned_recipes: v.pinned,
    shopping_day: v.shoppingDay ?? null,
    prep_day: v.prepDay ?? null,
  });
  if (!setupCheck.success) return fail(setupCheck.error.issues[0]?.message ?? "Check the dates");

  const context = await householdContext();
  if (!context.ok) return context;
  const { db, access } = context;
  const people = (await householdPeople(db, access)).filter((person) => v.personIds.includes(person.id));
  if (people.length !== v.personIds.length) return fail("One of the selected profiles no longer exists");
  if (access.role !== "owner" && people.some((person) => person.id !== access.personId && v.prefs[String(person.id)] !== undefined)) {
    return fail("You can only change your own ingredient preferences.");
  }
  const limited = await rateLimitMessage(db, "plan-generate", access.userId);
  if (limited) return fail(limited);
  // Turning off a switch that someone else's profile holds needs that person or an owner.
  let chosen = people;
  let dietWrites: { person: (typeof people)[number]; flags: ReturnType<typeof applyDietChange> }[] = [];
  if (v.diet) {
    const before = planDiet(people.map((person) => ({ diet: dietFlagsOf(person.dietFlags) })));
    const after = new Set(v.diet);
    const changes = people.map((person) => ({ person, flags: applyDietChange(person.dietFlags, before, after) }));
    const locked = access.role === "owner" ? undefined
      : changes.find(({ person, flags }) => person.id !== access.personId && [...before].some((flag) => !after.has(flag) && !flags.includes(flag) && person.dietFlags.includes(flag)));
    if (locked) return fail(`Only ${locked.person.name} or an owner can turn off ${locked.person.name}'s diet switches.`);
    dietWrites = changes.filter(({ person, flags }) => (access.role === "owner" || person.id === access.personId) && flags.join() !== [...dietFlagsOf(person.dietFlags)].join());
    // The plan follows what was chosen, including for people whose profiles this member cannot edit.
    chosen = people.map((person) => ({ ...person, dietFlags: [...after] }));
  }
  for (const p of people) {
    const pref = v.prefs[String(p.id)];
    if (pref) await savePrefs(db, access, p.id, pref.liked, pref.avoided);
  }

  const cuisines = setupCuisines(v.cuisines, v.cuisineBalance);
  const dinner = dinnerChoice(v.dinnerStyles, v.proteinRichDinners);
  const dates = datesBetween(v.startDate, v.endDate);
  const targets = await Promise.all(chosen.map((person) => toPersonTarget(person, v.startDate)));
  const seed = Math.floor(Math.random() * 2 ** 31);
  const candidates = await getCandidates(v.personIds);
  const plan = generatePlan(
    { dates, mealTypes: v.mealTypes as Slot[], people: targets, cuisines, dinner, maxActiveMin: v.maxActiveMin, weekdayMaxActiveMin: v.weekdayMaxActiveMin, weekendMaxActiveMin: v.weekendMaxActiveMin, healthFocus: v.healthFocus, prepStyle: v.prepStyle, pinnedRecipes: v.pinned, sameBreakfast: v.sameBreakfast, locked: [], seed },
    candidates,
  );
  if (plan.slots.length === 0) return fail("No recipes match these choices. Remove an avoided ingredient, turn off a diet switch or relax the time limit.");
  // Profiles change only when there is a plan to show for it: a switch tried on a setup that fails is not kept.
  for (const { person, flags } of dietWrites) await saveHouseholdDiet(db, access, person.id, flags);

  const now = new Date().toISOString();
  // Routine choices of the people in the plan are copied into the plan, so its groceries and prep stay stable if a choice changes later.
  const routineRows = await planRoutineRowsFor(db, v.personIds, v.startDate, v.endDate, 0);
  const planId = await persistHouseholdPlan(db, access, {
    setup: { personIds: v.personIds, startDate: v.startDate, endDate: v.endDate, mealTypes: v.mealTypes, cuisines, dinnerStyles: [...dinner.styles], proteinRichDinners: dinner.proteinRich, maxActiveMin: v.maxActiveMin, weekdayMaxActiveMin: v.weekdayMaxActiveMin ?? null, weekendMaxActiveMin: v.weekendMaxActiveMin ?? null, healthFocus: v.healthFocus, prepStyle: v.prepStyle, shoppingDay: v.shoppingDay ?? null, prepDay: v.prepDay ?? null, pinnedRecipes: v.pinned, sameBreakfast: v.sameBreakfast, createdAt: now },
    seed, slots: plan.slots, routines: routineRows, recipeIds: (await recipeIds()).bySlug, warnings: plan.warnings,
  });
  refresh(planId);
  return { ok: true, planId, gaps: plan.warnings.filter((w) => w.type === "protein_gap").length };
}

export type ImportDraftData = { planId: number; changed: boolean; libraryChanged: boolean; gaps: number };

async function importDraftCore(parsed: AnonDraft): Promise<Result<ImportDraftData>> {
  const now = new Date();
  if (isDraftExpired(parsed, now)) return fail("This draft has expired. Make the plan again.");
  const context = await householdContext();
  if (!context.ok) return context;
  const { db, access } = context;
  let personId: number;
  try { personId = requireHouseholdProfile(access); }
  catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  const saved = (await householdPeople(db, access)).find((p) => p.id === personId);
  if (!saved) return fail("Your profile is not available in this household.");
  const flags = [...dietFlagsOf([...saved.dietFlags, ...(parsed.setup.diet ?? [])])];
  const person = { ...saved, dietFlags: flags };
  const limited = await rateLimitMessage(db, "plan-generate", access.userId);
  if (limited) return fail(limited);
  // Likes and avoids made on the device join the saved ones for this plan; they are stored only after the plan is.
  const draftPrefs = parsed.setup.prefs[ANON_PERSON_ID] ?? { liked: [], avoided: [] };
  const stored = await getPrefs(personId);
  const avoided = [...new Set([...stored.avoided, ...draftPrefs.avoided])];
  const liked = [...new Set([...stored.liked, ...draftPrefs.liked])].filter((slug) => !avoided.includes(slug));
  const target = { ...(await toPersonTarget(person)), liked: new Set(liked), avoided: new Set(avoided) };
  const result = await importDraftPlan({
    db, access, draft: parsed, candidates: await getCandidates([personId]), target,
    recipeIds: (await recipeIds()).bySlug, libraryVersion: currentLibraryVersion(getData()), now,
  });
  if (!result.ok) return fail(result.error);
  if (draftPrefs.liked.length || draftPrefs.avoided.length) await savePrefs(db, access, personId, liked, avoided);
  if (flags.length !== saved.dietFlags.length) await saveHouseholdDiet(db, access, personId, flags);
  refresh(result.planId);
  return { ok: true, planId: result.planId, changed: result.changed, libraryChanged: result.libraryChanged, gaps: result.gaps };
}

/**
 * Saves a plan drafted on the device, after signup. Only the draft's seed and setup are used: the server rebuilds the
 * meals from the household's own recipes and feedback and never stores the client's slots. `changed` tells the UI the
 * saved plan differs from the draft (for example the library changed since it was made).
 */
export async function importAnonymousDraft(input: unknown): Promise<Result<ImportDraftData>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = AnonDraftSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "This draft could not be read. Make the plan again.");
  return importDraftCore(parsed.data);
}

/**
 * Finishes the action a visitor started before signing up. Goes through the existing actions only, so membership and
 * human-owned writes keep their own checks. Plan saving and favourites work; other kinds report that they are unsupported.
 */
export async function replayPendingIntent(intent: unknown, draft?: unknown): Promise<Result<{ replay: ReplayResult }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = parsePendingIntent(intent, new Date());
  if (!parsed) return fail("That saved action has expired or could not be read.");
  const replay = await replayIntent(parsed, {
    savePlan: async (raw) => {
      const draftParsed = AnonDraftSchema.safeParse(raw);
      if (!draftParsed.success) return { ok: false, error: "This draft could not be read. Make the plan again." };
      return importDraftCore(draftParsed.data);
    },
    favourite: (slug) => setRecipeFeedback(slug, { favourite: true }),
    rate: (slug, value) => setRecipeFeedback(slug, { rating: value }),
    ban: (slug) => setRecipeFeedback(slug, { banned: true }),
    tested: (slug) => setRecipeFeedback(slug, { tested: true }),
  }, draft);
  return { ok: true, replay };
}

/**
 * What the Review step shows: how many recipes pass the choices so far and whether each person's protein target can be
 * reached. Reads only; nothing is saved, including the likes and avoids in `prefs`.
 */
export async function previewFeasibility(input: FeasibilityInput): Promise<Result<{ result: FeasibilityResult }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = CreatePlanInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the plan setup");
  const v = parsed.data;
  const setupCheck = PlanSetupSchema.safeParse({
    person_ids: v.personIds.map(String),
    start_date: v.startDate,
    end_date: v.endDate,
    meal_types: v.mealTypes,
    max_active_min: v.maxActiveMin ?? undefined,
    pinned_recipes: v.pinned,
  });
  if (!setupCheck.success) return fail(setupCheck.error.issues[0]?.message ?? "Check the dates");

  const context = await householdContext();
  if (!context.ok) return context;
  const { db, access } = context;
  const people = (await householdPeople(db, access)).filter((person) => v.personIds.includes(person.id));
  if (people.length !== v.personIds.length) return fail("One of the selected profiles no longer exists");
  // The choices on screen win over what is saved, so the preview follows them before anything is stored.
  const targets = (await Promise.all(people.map((person) => toPersonTarget(person, v.startDate)))).map((t) => {
    const pref = v.prefs[t.id];
    const withDiet = v.diet ? { ...t, diet: new Set(v.diet) } : t;
    return pref ? { ...withDiet, liked: new Set(pref.liked.filter((l) => !pref.avoided.includes(l))), avoided: new Set(pref.avoided) } : withDiet;
  });
  const result = computeFeasibility({ ...v, cuisines: setupCuisines(v.cuisines, v.cuisineBalance), mealTypes: v.mealTypes as FeasibilityInput["mealTypes"] }, await getCandidates(v.personIds), targets);
  return { ok: true, result };
}

/** Marks one of the three after-plan steps (reviewed, shopping, prep) done. Doing it again changes nothing. */
export async function markPlanStep(planId: number, step: PlanStep): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const written = await planMutation(planId, (db) => writePlanStep(db, planId, step));
  if (!written.ok) return fail(written.error);
  refresh(planId);
  return { ok: true };
}

// ---------- Plan editing ----------

export async function regeneratePlan(planId: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const view = await getPlanView(planId);
  if (!view) return fail("Plan not found");
  const context = await householdContext();
  if (!context.ok) return context;
  const limited = await rateLimitMessage(context.db, "plan-generate", context.access.userId);
  if (limited) return fail(limited);
  const seed = Math.floor(Math.random() * 2 ** 31);
  const plan = generatePlan({ ...view.input, seed }, await getCandidates(view.people.map((p) => p.id)));
  const ids = (await recipeIds()).bySlug;
  const written = await planMutation(planId, async (db, access) => {
    await regenerateHouseholdPlan(db, access, planId, seed, plan.slots, ids, plan.warnings);
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

export async function toggleLock(planId: number, slotId: number, locked: boolean): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const written = await planMutation(planId, async (db) => {
    if (!(await slotBelongsToPlan(db, planId, slotId))) return fail("Meal not found in this plan.");
    await db.update(s.planSlots).set({ locked }).where(and(eq(s.planSlots.id, slotId), eq(s.planSlots.planId, planId)));
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

export interface SwapOption {
  slug: string;
  name: string;
  proteinG: number;
  kcal: number;
  activeMin: number;
  reason: string;
}

export async function getSwapOptions(planId: number, slotId: number): Promise<Result<{ options: SwapOption[]; current: string }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const view = await getPlanView(planId);
  const slot = view?.slots.find((x) => x.id === slotId);
  if (!view || !slot) return fail("Meal not found");
  const candidates = await getCandidates(view.people.map((p) => p.id));
  const generated: GeneratedPlan = { slots: view.slots, days: view.days, warnings: [] };
  const currentProtein = candidates.find((c) => c.slug === slot.recipeSlug)?.perServing.protein_g;
  const options = suggestSwaps(generated, { date: slot.date, slot: slot.slot }, view.input, candidates, 3).map((c) => {
    return {
      slug: c.slug,
      name: c.name,
      proteinG: Math.round(c.perServing.protein_g * 10) / 10,
      kcal: Math.round(c.perServing.kcal),
      activeMin: c.activeMin,
      reason: swapReason(c, currentProtein, view.input.people),
    };
  });
  return { ok: true, options, current: slot.recipeSlug };
}

export async function swapSlot(planId: number, slotId: number, recipeSlug: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const view = await getPlanView(planId);
  const slot = view?.slots.find((x) => x.id === slotId);
  const candidate = view && (await getCandidates(view.people.map((p) => p.id))).find((c) => c.slug === recipeSlug);
  if (!view || !slot || !candidate) return fail("Could not swap that meal");
  const rid = await recipeIds();
  const recipeId = rid.bySlug.get(recipeSlug);
  if (recipeId === undefined) return fail("Recipe not found");
  // Diet switches are hard limits, so they hold for a meal picked by hand too.
  if (!dietAllows(candidate, view.input.people)) return fail("That recipe does not fit this plan's diet switches.");
  // Meals that were eating this one's leftovers change with it.
  const changes = leftoverChanges(view.slots, slot, candidate, view.input.people);
  const follows = changes.filter((change) => change.recipeSlug === recipeSlug);
  const next = view.slots.map((meal) => {
    const change = changes.find((c) => c.date === meal.date && c.slot === meal.slot);
    if (meal.id === slotId) return { ...meal, recipeSlug, isLeftover: false };
    return change ? { ...meal, recipeSlug: change.recipeSlug, isLeftover: change.isLeftover } : meal;
  });
  // The swapped meal and any meal that moved to the new recipe are sized and given sides afresh.
  const resized = [slot, ...follows];
  const composed = composeChanged(next, resized, view.input, await getCandidates(view.people.map((p) => p.id)));
  const written = await planMutation(planId, async (tx) => {
    if (!(await slotBelongsToPlan(tx, planId, slotId))) return fail("Meal not found in this plan.");
    // A swapped meal is cooked fresh, so it is no longer a leftover.
    await tx.update(s.planSlots).set({ recipeId, isLeftover: false, reasons: ["chosen by you"] }).where(and(eq(s.planSlots.id, slotId), eq(s.planSlots.planId, planId)));
    for (const change of changes) {
      const meal = view.slots.find((x) => x.date === change.date && x.slot === change.slot);
      if (!meal) continue;
      await tx.update(s.planSlots).set({ isLeftover: change.isLeftover, ...(change.recipeSlug === recipeSlug ? { recipeId } : {}) })
        .where(and(eq(s.planSlots.id, meal.id), eq(s.planSlots.planId, planId)));
    }
    for (const target of resized) {
      const meal = composed.find((x) => x.date === target.date && x.slot === target.slot);
      const stored = view.slots.find((x) => x.date === target.date && x.slot === target.slot);
      if (!meal || !stored) continue;
      await tx.delete(s.planSlotPortions).where(eq(s.planSlotPortions.planSlotId, stored.id));
      for (const [pid, servings] of Object.entries(meal.servings)) await tx.insert(s.planSlotPortions).values({ planSlotId: stored.id, personId: Number(pid), servings });
      await tx.delete(s.planSlotSides).where(eq(s.planSlotSides.planSlotId, stored.id));
      await insertSides(tx, stored.id, meal.sides ?? [], rid.bySlug);
    }
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

export interface SideOption {
  slug: string;
  name: string;
  proteinG: number;
  kcal: number;
  activeMin: number;
}

/** A meal that is being cooked and the plan's recipes, when `side` really is on its plate (null: a side is being added). */
async function sideContext(planId: number, slotId: number, side: string | null) {
  const view = await getPlanView(planId);
  const slot = view?.slots.find((x) => x.id === slotId);
  if (!view || !slot || (side !== null && !slot.sides?.some((x) => x.recipeSlug === side))) return undefined;
  return { view, slot, candidates: await getCandidates(view.people.map((p) => p.id)) };
}

/** Without a `side`, what may be added to a one-dish dinner that has none. */
export async function getSideOptions(planId: number, slotId: number, side: string | null): Promise<Result<{ options: SideOption[] }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const found = await sideContext(planId, slotId, side);
  if (!found) return fail("That side is not on this meal any more.");
  const offered = side === null ? sideAdditions(found.slot, found.view.input, found.candidates) : sideAlternatives(found.slot, side, found.view.input, found.candidates);
  const options = offered.map((c) => ({
    slug: c.slug, name: c.name, proteinG: Math.round(c.perServing.protein_g * 10) / 10, kcal: Math.round(c.perServing.kcal), activeMin: c.activeMin,
  }));
  return { ok: true, options };
}

/** Replaces one side of a meal, removes it (`next` is null) or adds one (`side` is null). Meals reheating this one change with it. */
export async function changeSide(planId: number, slotId: number, side: string | null, next: string | null): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const found = await sideContext(planId, slotId, side);
  if (!found) return fail("That side is not on this meal any more.");
  const { view, slot, candidates } = found;
  if (slot.locked) return fail("Unlock this meal to change its sides.");
  // Diet switches and time limits hold for a side picked by hand too, so only what was offered is accepted.
  const to = next === null ? null
    : (side === null ? sideAdditions(slot, view.input, candidates) : sideAlternatives(slot, side, view.input, candidates)).find((c) => c.slug === next);
  if (to === undefined || (side === null && to === null)) return fail("That side does not fit this meal's time limit or the plan's diet switches.");
  const changes = sideChanges(view.slots, slot, side, to, candidates);
  const ids = (await recipeIds()).bySlug;
  const written = await planMutation(planId, async (tx) => {
    if (!(await slotBelongsToPlan(tx, planId, slotId))) return fail("Meal not found in this plan.");
    for (const change of changes) {
      const meal = view.slots.find((x) => x.date === change.date && x.slot === change.slot);
      if (!meal) continue;
      await tx.delete(s.planSlotSides).where(eq(s.planSlotSides.planSlotId, meal.id));
      await insertSides(tx, meal.id, change.sides, ids);
    }
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

/**
 * Marks a meal as not being cooked, or puts it back (`null`). Anything that was going to eat its leftovers is cooked
 * fresh instead.
 */
export async function setSkip(planId: number, slotId: number, skip: "skipped" | "out" | null): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (skip !== null && skip !== "skipped" && skip !== "out") return fail("Choose skipped or eating out");
  const view = await getPlanView(planId);
  const slot = [...(view?.slots ?? []), ...(view?.skipped ?? [])].find((x) => x.id === slotId);
  if (!view || !slot) return fail("Meal not found");
  const changes = skip ? leftoverChanges(view.slots, slot, null, view.input.people) : [];
  const written = await planMutation(planId, async (tx) => {
    if (!(await slotBelongsToPlan(tx, planId, slotId))) return fail("Meal not found in this plan.");
    await tx.update(s.planSlots).set({ skip, isLeftover: false }).where(and(eq(s.planSlots.id, slotId), eq(s.planSlots.planId, planId)));
    for (const change of changes) {
      const meal = view.slots.find((x) => x.date === change.date && x.slot === change.slot);
      if (meal) await tx.update(s.planSlots).set({ isLeftover: change.isLeftover }).where(and(eq(s.planSlots.id, meal.id), eq(s.planSlots.planId, planId)));
    }
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

export async function renamePlan(planId: number, name: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = z.string().trim().max(60, "Use 60 characters or fewer").safeParse(name);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the name");
  const written = await planMutation(planId, async (db) => {
    await db.update(s.plans).set({ name: parsed.data || null }).where(eq(s.plans.id, planId));
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

/** A copy of the plan on new dates, with the same meals. */
export async function repeatPlan(planId: number, startDate: string): Promise<Result<{ planId: number }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!z.iso.date().safeParse(startDate).success) return fail("Choose a start date");
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    const copy = await repeatHouseholdPlan(context.db, context.access, planId, startDate, new Date().toISOString());
    refresh(copy);
    return { ok: true, planId: copy };
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
}

export async function setPortion(planId: number, slotId: number, personId: number, servings: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!Number.isFinite(servings) || !(servings >= 0.25 && servings <= 4)) return fail("Servings must be between 0.25 and 4");
  const q = Math.round(servings * 4) / 4;
  const written = await planMutation(planId, async (db) => {
    if (!(await slotBelongsToPlan(db, planId, slotId, personId))) return fail("That portion is not part of this plan.");
    await db.update(s.planSlotPortions).set({ servings: q })
      .where(and(eq(s.planSlotPortions.planSlotId, slotId), eq(s.planSlotPortions.personId, personId)));
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

export async function deletePlan(planId: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const written = await planMutation(planId, async (db, access) => {
    await deleteHouseholdPlan(db, access, planId);
    return { ok: true };
  });
  if (written.ok) refresh();
  return written;
}

// ---------- Recipes ----------

export async function setRecipeFeedback(
  slug: string,
  patch: { favourite?: boolean; banned?: boolean; rating?: number | null; tested?: boolean; notes?: string | null },
): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = FeedbackInput.safeParse(patch);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check your recipe feedback.");
  const context = await householdContext();
  if (!context.ok) return context;
  const id = (await recipeIds()).bySlug.get(slug);
  if (id === undefined) return fail("Recipe not found");
  const { db, access } = context;
  try {
    const personId = requireHouseholdProfile(access);
    await mutateHouseholdPerson(db, access, personId, async (tx) => {
      await tx.select({ id: s.households.id }).from(s.households).where(eq(s.households.id, access.householdId)).for("update");
      await writePersonalRecipeFeedback(tx, personId, id, parsed.data, access.householdId);
    });
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  refresh();
  return { ok: true };
}

// ---------- Photos ----------

/** Adds a photo the person took to a recipe. The phone has already resized it; the server checks and re-encodes it. */
export async function uploadRecipePhoto(formData: FormData): Promise<Result<{ uid: string }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!photoWritesEnabled()) return fail("Photo changes are disabled in preview deployments.");
  const slug = formData.get("recipe");
  const file = formData.get("photo");
  if (typeof slug !== "string" || !(file instanceof File)) return fail("Choose a photo first.");
  const context = await householdContext();
  if (!context.ok) return context;
  const limited = await rateLimitMessage(context.db, "photo-upload", context.access.userId);
  if (limited) return fail(limited);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await photoMutation<{ uid: string; recipeSlug: string }>((db, scope) =>
    addRecipePhotoChecked(db, getBlobStore(), { ...scope, recipeSlug: slug, bytes }));
  if (!result.ok) return result;
  refreshRecipe(result.recipeSlug);
  return { ok: true, uid: result.uid };
}

export async function removePhoto(uid: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!photoWritesEnabled()) return fail("Photo changes are disabled in preview deployments.");
  const result = await photoMutation<{ recipeSlug: string | null }>((db, scope) => removePhotoChecked(db, getBlobStore(), uid, scope));
  if (!result.ok) return result;
  if (result.recipeSlug) refreshRecipe(result.recipeSlug);
  return { ok: true };
}

export async function makeCoverPhoto(uid: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!photoWritesEnabled()) return fail("Photo changes are disabled in preview deployments.");
  const result = await photoMutation<{ recipeSlug: string | null }>((db, scope) => makeCoverChecked(db, uid, scope));
  if (!result.ok) return result;
  if (result.recipeSlug) refreshRecipe(result.recipeSlug);
  return { ok: true };
}

// ---------- Groceries ----------

export async function setGroceryChecked(planId: number, ingredientSlug: string, checked: boolean): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const ingredientId = (await ingredientIds()).bySlug.get(ingredientSlug);
  if (ingredientId === undefined) return fail("Unknown ingredient");
  return planMutation(planId, async (db) => {
    await db.insert(s.groceryState).values({ planId, ingredientId, checked })
      .onConflictDoUpdate({ target: [s.groceryState.planId, s.groceryState.ingredientId], set: { checked } });
    return { ok: true };
  });
}

export async function addManualItem(planId: number, text: string): Promise<Result<{ id: number }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const t = text.trim();
  if (!t) return fail("Type an item first");
  if (t.length > 120) return fail("That is too long");
  const written = await planMutation<{ id: number }>(planId, async (db) => {
    const [row] = await db.insert(s.groceryManual).values({ planId, text: t, checked: false }).returning({ id: s.groceryManual.id });
    return { ok: true, id: row!.id };
  });
  if (written.ok) revalidatePath("/groceries");
  return written;
}

export async function setManualChecked(id: number, checked: boolean): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!Number.isSafeInteger(id) || id <= 0) return fail("Shopping item not found.");
  const [item] = await (await getDb()).select({ planId: s.groceryManual.planId }).from(s.groceryManual).where(eq(s.groceryManual.id, id));
  if (!item) return fail("Shopping item not found.");
  return planMutation(item.planId, async (db) => {
    if (!(await manualItemExists(db, id))) return fail("Shopping item not found.");
    await db.update(s.groceryManual).set({ checked }).where(and(eq(s.groceryManual.id, id), eq(s.groceryManual.planId, item.planId)));
    return { ok: true };
  });
}

export async function removeManualItem(id: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (!Number.isSafeInteger(id) || id <= 0) return fail("Shopping item not found.");
  const [item] = await (await getDb()).select({ planId: s.groceryManual.planId }).from(s.groceryManual).where(eq(s.groceryManual.id, id));
  if (!item) return fail("Shopping item not found.");
  const written = await planMutation(item.planId, async (db) => {
    if (!(await manualItemExists(db, id))) return fail("Shopping item not found.");
    await db.delete(s.groceryManual).where(and(eq(s.groceryManual.id, id), eq(s.groceryManual.planId, item.planId)));
    return { ok: true };
  });
  if (written.ok) revalidatePath("/groceries");
  return written;
}

// ---------- Today card ----------

export async function setHabitDone(date: string, personId: number, habitSlug: string, done: boolean): Promise<Result> {
  const denied = await actionDenial({ personId });
  if (denied) return denied;
  return personMutation(personId, async (db) => {
    const [habit] = await db.select({ id: s.habits.id }).from(s.habits).where(eq(s.habits.slug, habitSlug)).limit(1);
    if (!habit) return fail("Unknown habit");
    await db.insert(s.habitLog).values({ date, personId, habitId: habit.id, done })
      .onConflictDoUpdate({ target: [s.habitLog.date, s.habitLog.personId, s.habitLog.habitId], set: { done } });
    return { ok: true };
  });
}

export async function setPrepDone(date: string, taskKey: string, done: boolean): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const match = /^(?:night|prep):([1-9]\d*):/.exec(taskKey);
  if (!match || taskKey.length > 256) return fail("Prep task not found in this plan.");
  const planId = Number(match[1]);
  const view = await getPlanView(planId);
  if (!view) return fail("Plan not found.");
  const night = await loadNight(view, await householdToday());
  const task = night.tasks.find((t) => t.key === taskKey);
  const session = night.guide.sessions.find((se) => se.events.some((event) => `prep:${planId}:${event.id}` === taskKey));
  if (!task && !session) return fail("Prep task not found in this plan.");
  date = task?.dueDate ?? session!.date;
  return planMutation(planId, async (db, access) => {
    await db.insert(s.prepTaskState).values({ householdId: access.householdId, date, taskKey, done })
      .onConflictDoUpdate({
        target: [s.prepTaskState.householdId, s.prepTaskState.date, s.prepTaskState.taskKey], set: { done },
      });
    return { ok: true };
  });
}

export async function enableShake(planId: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const view = await getPlanView(planId);
  if (!view) return fail("Plan not found");
  if (view.mealTypes.includes("shake")) return { ok: true };
  const mealTypes: Slot[] = [...view.mealTypes, "shake"];
  const seed = Math.floor(Math.random() * 2 ** 31);
  const plan = generatePlan({ ...view.input, mealTypes, seed }, await getCandidates(view.people.map((p) => p.id)));
  const ids = (await recipeIds()).bySlug;
  const written = await planMutation(planId, async (db, access) => {
    await db.update(s.planSetups).set({ mealTypes }).where(eq(s.planSetups.id, view.setupId));
    await regenerateHouseholdPlan(db, access, planId, seed, plan.slots, ids, plan.warnings);
    return { ok: true };
  });
  if (written.ok) refresh(planId);
  return written;
}

// ---------- Settings: reset ----------

/** Deletes user data for one scope after backing the database up. Content under /data is never touched. */
export async function resetScope(scope: string, typed: string): Promise<Result<{ backup: string | null }>> {
  const denied = await actionDenial("owner");
  if (denied) return denied;
  if (!(RESET_SCOPES as readonly string[]).includes(scope)) return fail("Unknown reset option");
  const sc = scope as ResetScope;
  if (NEEDS_TYPED_CONFIRM.includes(sc) && typed.trim() !== CONFIRM_WORD) return fail(`Type ${CONFIRM_WORD} to confirm`);
  try {
    const context = await householdContext();
    if (!context.ok) return context;
    const backup = await backupBeforeReset();
    await resetHouseholdData(context.db, context.access, sc, getBlobStore());
    refresh();
    return { ok: true, backup: backup ? path.relative(process.cwd(), backup) : null };
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    if (error instanceof ResetUnavailableError) return fail(`Reset failed and nothing was changed: ${error.message}`);
    console.error("Household reset did not complete.", { code: error instanceof ResetPhotoCleanupError ? "photo-cleanup-failed" : "reset-unavailable" });
    return fail(error instanceof ResetPhotoCleanupError ? error.message : "Reset could not complete. Ask the operator to check the recovery and storage status before retrying.");
  }
}

// ---------- Household settings ----------

/** Time zone, date style and paper size. They change every dated screen and file, so everything is read again. */
export async function updateHouseholdSettings(input: unknown): Promise<Result> {
  const denied = await actionDenial("owner");
  if (denied) return denied;
  const parsed = HouseholdSettingsInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Those settings cannot be saved.");
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    await saveHouseholdSettings(context.db, context.access, parsed.data);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Starts an unset household off with what its owner's browser says. Never changes a value that is already there. */
export async function adoptBrowserHouseholdDefaults(language: string, timeZone: string): Promise<Result> {
  const denied = await actionDenial("owner");
  if (denied) return denied;
  const parsed = z.object({ language: z.string().max(100), timeZone: z.string().max(100) }).safeParse({ language, timeZone });
  if (!parsed.success) return fail("The browser's settings could not be read.");
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    await adoptBrowserDefaults(context.db, context.access, parsed.data.language, parsed.data.timeZone);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------- Spreadsheet and sharing ----------

/** The plan's export model, asked for when the spreadsheet or the share sheet opens. Another household's plan is not found. */
export async function getPlanSheet(planId: number): Promise<Result<{ sheet: PlanExport }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const sheet = await getPlanExport(planId);
  return sheet ? { ok: true, sheet } : fail("Plan not found");
}

// ---------- Saved list views ----------

const ViewInput = z.object({
  list: z.enum(VIEW_LISTS),
  // A URL query string of our own making: letters, digits and the few separators the filter system writes.
  query: z.string().max(500).regex(/^[A-Za-z0-9_=&,.\-+%]*$/, "That view cannot be saved"),
});

/** Makes this query the list's default view. Replaces the previous default for the list. */
export async function saveDefaultView(list: string, query: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = ViewInput.safeParse({ list, query });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "That view cannot be saved");
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    await changeHouseholdDefaultView(context.db, context.access, parsed.data.list, parsed.data.query);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  revalidatePath(`/${parsed.data.list}`);
  return { ok: true };
}

export async function clearDefaultView(list: string): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const parsed = ViewInput.shape.list.safeParse(list);
  if (!parsed.success) return fail("Unknown list");
  const context = await householdContext();
  if (!context.ok) return context;
  try {
    await changeHouseholdDefaultView(context.db, context.access, parsed.data, null);
  } catch (error) {
    if (error instanceof HouseholdAccessError) return fail(error.message);
    throw error;
  }
  revalidatePath(`/${parsed.data}`);
  return { ok: true };
}

// ---------- Parts of a meal ----------

/**
 * Chooses how a part of a meal (a component such as hummus) is provided for one plan: make it, buy it ready-made, or
 * already have it. "Make" is the default, so choosing it removes the row. Groceries, the prep guide and the reminders
 * read this.
 */
export async function setPartMode(planId: number, componentSlug: string, mode: PartMode): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const written = await planMutation(planId, (db) => writePartMode(db, getData().recipes, planId, componentSlug, mode));
  if (!written.ok) return fail(written.error);
  revalidatePath(`/plan/${planId}/prep`);
  revalidatePath("/groceries");
  refresh(planId);
  return { ok: true };
}

// ---------- Recipe links ----------

function refreshRecipe(slug: string) {
  revalidatePath(`/recipes/${slug}`);
  revalidatePath(`/recipes/${slug}/cook`);
}

/** Saves a link to a recipe page, video or article on a recipe or one of its parts. Human-owned data. */
export async function addLink(input: LinkInput): Promise<Result<{ id: number }>> {
  const denied = await actionDenial();
  if (denied) return denied;
  const result = await householdMutation<{ id: number; recipeSlug: string }>((db, access) =>
    addLinkChecked(db, getData().recipes, input, access.personId, access.householdId));
  if (!result.ok) return result;
  refreshRecipe(result.recipeSlug);
  return { ok: true, id: result.id };
}

export async function updateLink(id: number, input: LinkInput): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const result = await householdMutation<{ recipeSlug: string }>((db, access) =>
    updateLinkChecked(db, getData().recipes, id, input, access.householdId));
  if (!result.ok) return result;
  refreshRecipe(result.recipeSlug);
  return { ok: true };
}

export async function removeLink(id: number): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  const result = await householdMutation<{ recipeSlug: string }>((db, access) => removeLinkChecked(db, id, access.householdId));
  if (!result.ok) return result;
  refreshRecipe(result.recipeSlug);
  return { ok: true };
}

export async function moveLink(id: number, direction: "up" | "down"): Promise<Result> {
  const denied = await actionDenial();
  if (denied) return denied;
  if (direction !== "up" && direction !== "down") return fail("Direction must be up or down");
  const result = await householdMutation<{ recipeSlug: string }>((db, access) => moveLinkChecked(db, id, direction, access.householdId));
  if (!result.ok) return result;
  refreshRecipe(result.recipeSlug);
  return { ok: true };
}

// ---------- Routines ----------

/**
 * Saves one person's choice of a daily routine (methi water, soaked almonds): on or off, which days, when in the day, how
 * many servings. Anything not given keeps the person's earlier choice, then the routine's defaults. The choice is copied
 * into each plan when the plan is made, so changing it affects the next plan, not one already made.
 */
export async function setPersonRoutine(
  personId: number,
  habitSlug: string,
  patch: { active: boolean; days?: IsoWeekday[]; timeOfDay?: TimeOfDay; servings?: number },
): Promise<Result> {
  const denied = await actionDenial({ personId });
  if (denied) return denied;
  const catalog = catalogByHabit(getRoutineCatalog(getData()));
  const res = await personMutation(personId, (db) => savePersonRoutine(db, catalog, personId, habitSlug, patch));
  if (!res.ok) return fail(res.error);
  revalidatePath(`/profiles/${personId}`);
  revalidatePath("/profiles");
  return { ok: true };
}
