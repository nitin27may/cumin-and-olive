import { currentPlan } from "@/lib/plan/current";
import { APP_TZ, todayISO } from "@/lib/server/time";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { cache } from "react";
import * as s from "@/lib/db/schema";
import { buildCandidates } from "@/lib/planner/candidates";
import type { Feedback } from "@/lib/planner/candidates";
import { setupCuisines, type CuisineChoice } from "@/lib/planner/cuisine";
import { datesBetween } from "@/lib/planner/dates";
import { dinnerChoice, type DinnerChoice } from "@/lib/planner/dinner-style";
import type { PlanMilestones } from "@/lib/planner/feasibility-types";
import { outcomeWarnings, summariseDays } from "@/lib/planner/generate";
import { dietFlagsOf } from "@/lib/planner/diet";
import { estimateKcal } from "@/lib/planner/energy";
import { dishesOf } from "@/lib/plan/dishes";
import { isIsoWeekday } from "@/lib/planner/weekdays";
import { groceryProgressFrom } from "@/lib/plan/phase";
import type { GroceryProgress } from "@/lib/plan/phase";
import type { PartModes } from "@/lib/parts/mode";
import type { PlanMealRef } from "@/lib/grocery/aggregate";
import type { RoutineInput } from "@/lib/prep/night";
import { getRoutineCatalog, catalogByHabit } from "@/lib/routines/catalog";
import { routineInputs, routineMealRefs } from "@/lib/routines/schedule";
import type { IsoWeekday, PersonRoutineView, PlanRoutineView } from "@/lib/routines/types";
import type { RecipeLinkView } from "@/lib/links/types";
import type { Candidate, DayPersonSummary, PersonTarget, PlanInput, PlannedSlot, PlanWarning, Slot } from "@/lib/planner/types";
import { getData, getDb } from "./context";
import { recipeLinksFor } from "./link-view";
import { readPartModes } from "./part-state";
import { readPlanMilestones } from "./plan-progress";
import { readPersonRoutines, readPlanRoutines } from "./routine-state";
import { readTodayRoutines } from "./today-routines";
import type { TodayRoutine } from "./today-routines";
import { resetCounts } from "./reset";
import { readHouseholdSettings } from "./household-settings";
import { resolveSettings } from "../household/settings";
import type { HouseholdSettings, StoredHouseholdSettings } from "../household/settings";
import type { ResetCounts } from "./reset";
import { defaultViewQuery } from "./saved-views";
import { householdFeedback, personalFeedback, planningFeedback } from "./feedback";
import { requireMember } from "../auth/access";
import { memberHouseholdAccess } from "../auth/household-access";
import { householdPeople, householdPerson, householdPlan, householdPlans } from "./household-plans";
import { HouseholdAccessError } from "../auth/household";
import type { Db } from "../db/client";
import { libraryPhotoManifest } from "../library-photos/manifest";
import { creditedPhotos, photoIndex, photosOfRecipe, photosOfIngredient } from "./photo-index";
import { decidedLibraryReview } from "./library-decided";
import { pendingLibraryReview, type PendingFilter, type SubjectNames } from "./library-review";
import type { ReviewFilter } from "./photo-review";
import type { CandidateFile } from "../photos/candidates";

export type PersonRow = typeof s.people.$inferSelect;

/** Once per server render (see `requireMember`); outside a render every call checks again. */
const requestHousehold = cache(async (db: Db) => memberHouseholdAccess(db, await requireMember()));

/** The household's row once per render; `complete` is false while anything is still on a fallback. */
const householdSettingsRow = cache(async (): Promise<StoredHouseholdSettings | undefined> => {
  const db = await getDb();
  return readHouseholdSettings(db, (await requestHousehold(db)).householdId);
});

export async function getHouseholdSettings(): Promise<HouseholdSettings & { complete: boolean }> {
  const row = await householdSettingsRow();
  return { ...resolveSettings(row, APP_TZ), complete: !!(row?.timeZone && row.locale && row.paperSize) };
}

/** Today's calendar date where the household is. */
export async function householdToday(now: Date = new Date()): Promise<string> {
  return todayISO(now, (await getHouseholdSettings()).timeZone);
}

export async function getPhotoIndex() {
  const db = await getDb();
  return photoIndex(db, (await requestHousehold(db)).householdId, await libraryPhotoManifest());
}

export async function getRecipePhotos(recipeId: number) {
  const db = await getDb();
  return photosOfRecipe(db, recipeId, (await requestHousehold(db)).householdId, await libraryPhotoManifest());
}

export async function getIngredientPhotos(slug: string) {
  const db = await getDb();
  return photosOfIngredient(db, slug, (await requestHousehold(db)).householdId, await libraryPhotoManifest());
}

export async function getCreditedPhotos() {
  const db = await getDb();
  return creditedPhotos(db, (await requestHousehold(db)).householdId, await libraryPhotoManifest());
}

/** Candidates waiting for a library decision. Library approvals are shared, so this is not household scoped. */
export async function getPhotoReview(file: CandidateFile, names: SubjectNames, filter: PendingFilter = {}) {
  return pendingLibraryReview(await getDb(), file, names, filter);
}

/** Approved library photos and rejected candidates for the "Decided" view. Not household scoped. */
export async function getDecidedReview(file: CandidateFile, names: SubjectNames, filter: ReviewFilter = {}) {
  return decidedLibraryReview(await getDb(), file, names, filter);
}

async function requestPlan(db: Db, planId: number) {
  const access = await requestHousehold(db);
  const row = await householdPlan(db, access, planId);
  if (!row) throw new HouseholdAccessError("This plan is not available in your household.");
  await selectedPeople(db, row.setup.personIds, access.householdId);
  return { ...row, access };
}

async function requestPerson(db: Db, personId: number) {
  const person = await householdPerson(db, await requestHousehold(db), personId);
  if (!person) throw new HouseholdAccessError("This profile is not available in your household.");
  return person;
}

async function selectedPeople(db: Db, ids: readonly number[], householdId: string): Promise<PersonRow[]> {
  const people = ids.length ? await db.select().from(s.people).where(and(
    inArray(s.people.id, ids), eq(s.people.householdId, householdId),
  )).orderBy(s.people.id) : [];
  if (!people.length || new Set(ids).size !== ids.length || people.length !== ids.length) {
    throw new HouseholdAccessError("This plan contains profiles outside its household.");
  }
  return people;
}

export function proteinTargetOf(p: PersonRow): number {
  if (p.proteinTargetG) return p.proteinTargetG;
  return Math.round((p.proteinGPerKg ?? 1.2) * p.weightKg);
}

export async function listPeople(): Promise<PersonRow[]> {
  const db = await getDb();
  return householdPeople(db, await requestHousehold(db));
}

export async function getPerson(id: number): Promise<PersonRow | undefined> {
  const db = await getDb();
  return householdPerson(db, await requestHousehold(db), id);
}

export async function getPrefs(personId: number): Promise<{ liked: string[]; avoided: string[] }> {
  const db = await getDb();
  await requestPerson(db, personId);
  const rows = await db
    .select({ kind: s.preferences.kind, slug: s.ingredients.slug })
    .from(s.preferences)
    .innerJoin(s.ingredients, eq(s.ingredients.id, s.preferences.ingredientId))
    .where(eq(s.preferences.personId, personId));
  return {
    liked: rows.filter((r) => r.kind === "like").map((r) => r.slug),
    avoided: rows.filter((r) => r.kind === "avoid").map((r) => r.slug),
  };
}

export async function toPersonTarget(p: PersonRow, onDate?: string): Promise<PersonTarget> {
  const date = onDate ?? await householdToday();
  const prefs = await getPrefs(p.id);
  return {
    id: String(p.id),
    name: p.name,
    proteinTargetG: proteinTargetOf(p),
    kcalTarget: p.kcalTarget,
    estimatedKcal: estimateKcal(p, date),
    diet: dietFlagsOf(p.dietFlags),
    liked: new Set(prefs.liked),
    avoided: new Set(prefs.avoided),
  };
}

export async function feedbackMap(personId?: number): Promise<Map<string, Feedback>> {
  const db = await getDb();
  const access = await requestHousehold(db);
  if (personId !== undefined) await selectedPeople(db, [personId], access.householdId);
  return personId === undefined ? householdFeedback(db, access.householdId) : personalFeedback(db, personId, access.householdId);
}

/** Keyed by a string because `cache` compares arguments by identity, and callers build a new id array each time. */
const candidatesFor = cache(async (key: string): Promise<Candidate[]> => {
  const personIds = key ? key.split(",").map(Number) : [];
  const db = await getDb();
  const access = await requestHousehold(db);
  if (personIds.length) await selectedPeople(db, personIds, access.householdId);
  return buildCandidates(getData(), await planningFeedback(db, personIds, access.householdId));
});

export async function getCandidates(personIds: readonly number[] = []): Promise<Candidate[]> {
  return candidatesFor(personIds.join(","));
}

export async function recipeIds(): Promise<{ bySlug: Map<string, number>; byId: Map<number, string> }> {
  const rows = await (await getDb()).select({ id: s.recipes.id, slug: s.recipes.slug }).from(s.recipes);
  return { bySlug: new Map(rows.map((r) => [r.slug, r.id])), byId: new Map(rows.map((r) => [r.id, r.slug])) };
}

export async function ingredientIds(): Promise<{ bySlug: Map<string, number>; byId: Map<number, string> }> {
  const rows = await (await getDb()).select({ id: s.ingredients.id, slug: s.ingredients.slug }).from(s.ingredients);
  return { bySlug: new Map(rows.map((r) => [r.slug, r.id])), byId: new Map(rows.map((r) => [r.id, r.slug])) };
}

export interface StoredSlot extends PlannedSlot {
  id: number;
}

export interface SkippedSlot extends StoredSlot {
  skip: "skipped" | "out";
}

export interface PlanView {
  name: string | null;
  /** Meals nobody is cooking. They are not in `slots`, so no list, total or export counts them. */
  skipped: SkippedSlot[];
  warnings: PlanWarning[];
  id: number;
  setupId: number;
  seed: number;
  createdAt: string;
  startDate: string;
  endDate: string;
  dates: string[];
  mealTypes: Slot[];
  cuisines: CuisineChoice[];
  maxActiveMin: number | null;
  /** Chosen weekdays (ISO 1 to 7), or null when the plan has no preference. */
  shoppingDay: IsoWeekday | null;
  prepDay: IsoWeekday | null;
  people: PersonRow[];
  slots: StoredSlot[];
  days: DayPersonSummary[];
  input: PlanInput;
}

/** The plan covering today, else the next to start. Undefined when every saved plan is over. */
export async function currentPlanId(today?: string): Promise<number | undefined> {
  return currentPlan(await listPlans(500), today ?? await householdToday())?.id;
}

export async function listPlans(limit = 10): Promise<{ id: number; startDate: string; endDate: string; createdAt: string; name: string | null; personIds: number[] }[]> {
  const db = await getDb();
  return householdPlans(db, await requestHousehold(db), limit);
}

/** Whether this household has the plan: cheap enough to answer before anything is streamed, so a miss is still a 404. */
export async function planAvailable(planId: number): Promise<boolean> {
  if (!Number.isSafeInteger(planId) || planId <= 0) return false;
  const db = await getDb();
  return !!(await householdPlan(db, await requestHousehold(db), planId));
}

/** The page and the export model both need the view; a render builds it once. */
const planViewFor = cache((planId: number) => buildPlanView(planId));

export async function getPlanView(planId: number, candidates?: Candidate[]): Promise<PlanView | undefined> {
  return candidates ? buildPlanView(planId, candidates) : planViewFor(planId);
}

async function buildPlanView(planId: number, candidates?: Candidate[]): Promise<PlanView | undefined> {
  if (!Number.isSafeInteger(planId) || planId <= 0) return undefined;
  const db = await getDb();
  const access = await requestHousehold(db);
  const row = await householdPlan(db, access, planId);
  if (!row) return undefined;
  const people = await selectedPeople(db, row.setup.personIds, access.householdId);
  const cands = candidates ?? (await getCandidates(row.setup.personIds));
  const rid = await recipeIds();
  const slotRows = await db.select().from(s.planSlots).where(eq(s.planSlots.planId, planId)).orderBy(s.planSlots.date, s.planSlots.id);
  const portionRows = slotRows.length
    ? await db.select().from(s.planSlotPortions).where(inArray(s.planSlotPortions.planSlotId, slotRows.map((r) => r.id)))
    : [];
  if (portionRows.some((portion) => !row.setup.personIds.includes(portion.personId))) {
    throw new HouseholdAccessError("This plan contains portions outside its selected profiles.");
  }
  const sideRows = slotRows.length
    ? await db.select().from(s.planSlotSides).where(inArray(s.planSlotSides.planSlotId, slotRows.map((r) => r.id)))
      .orderBy(s.planSlotSides.planSlotId, s.planSlotSides.recipeId, s.planSlotSides.personId)
    : [];
  if (sideRows.some((side) => !row.setup.personIds.includes(side.personId))) {
    throw new HouseholdAccessError("This plan contains portions outside its selected profiles.");
  }
  const sidesOf = (slotId: number) => {
    const bySlug = new Map<string, Record<string, number>>();
    for (const side of sideRows.filter((x) => x.planSlotId === slotId)) {
      const slug = rid.byId.get(side.recipeId) ?? "";
      bySlug.set(slug, { ...bySlug.get(slug), [String(side.personId)]: side.servings });
    }
    return [...bySlug].map(([recipeSlug, servings]) => ({ recipeSlug, servings }));
  };
  const all = slotRows.map((r) => ({
    id: r.id,
    date: r.date,
    slot: r.slot,
    recipeSlug: rid.byId.get(r.recipeId) ?? "",
    locked: r.locked,
    isLeftover: r.isLeftover,
    servings: Object.fromEntries(portionRows.filter((p) => p.planSlotId === r.id).map((p) => [String(p.personId), p.servings])),
    reasons: r.reasons ?? [],
    sides: sidesOf(r.id),
    skip: r.skip,
  }));
  const slots: StoredSlot[] = all.filter((x) => !x.skip).map(({ skip: _skip, ...slot }) => slot);
  const skipped = all.filter((x): x is typeof x & { skip: "skipped" | "out" } => !!x.skip);
  const dates = datesBetween(row.setup.startDate, row.setup.endDate);
  const targets = await Promise.all(people.map((p) => toPersonTarget(p, row.setup.startDate)));
  const input: PlanInput = {
    dates,
    mealTypes: row.setup.mealTypes as Slot[],
    people: targets,
    cuisines: setupCuisines(row.setup.cuisines, row.setup.cuisineBalance),
    dinner: dinnerChoice(row.setup.dinnerStyles, row.setup.proteinRichDinners),
    maxActiveMin: row.setup.maxActiveMin,
    weekdayMaxActiveMin: row.setup.weekdayMaxActiveMin,
    weekendMaxActiveMin: row.setup.weekendMaxActiveMin,
    healthFocus: row.setup.healthFocus ?? undefined,
    prepStyle: row.setup.prepStyle ?? undefined,
    pinnedRecipes: row.setup.pinnedRecipes ?? [],
    locked: slots.filter((x) => x.locked).map((x) => ({ date: x.date, slot: x.slot, recipeSlug: x.recipeSlug, servings: x.servings, sides: x.sides })),
    skipped: skipped.map((x) => ({ date: x.date, slot: x.slot })),
    sameBreakfast: row.setup.sameBreakfast ?? false,
    seed: row.plan.seed,
  };
  const byslug = new Map(cands.map((c) => [c.slug, c]));
  return {
    id: planId,
    setupId: row.setup.id,
    seed: row.plan.seed,
    createdAt: row.plan.createdAt,
    startDate: row.setup.startDate,
    endDate: row.setup.endDate,
    dates,
    mealTypes: input.mealTypes as Slot[],
    cuisines: input.cuisines as CuisineChoice[],
    maxActiveMin: row.setup.maxActiveMin,
    shoppingDay: isIsoWeekday(row.setup.shoppingDay) ? row.setup.shoppingDay : null,
    prepDay: isIsoWeekday(row.setup.prepDay) ? row.setup.prepDay : null,
    people,
    slots,
    days: summariseDays(slots, targets, byslug, dates, input.mealTypes, input.skipped),
    input,
    name: row.plan.name,
    skipped,
    warnings: [
      ...(row.plan.warnings ?? []).map((w) => ({ type: "few_options" as const, ...w, slot: w.slot as Slot })),
      ...outcomeWarnings(slots, summariseDays(slots, targets, byslug, dates, input.mealTypes, input.skipped), input, byslug),
    ],
  };
}

export async function lastSetup(): Promise<{ personIds: number[]; mealTypes: Slot[]; cuisines: CuisineChoice[]; dinner: DinnerChoice; maxActiveMin: number | null; weekdayMaxActiveMin: number | null; weekendMaxActiveMin: number | null; days: number; healthFocus: { nutrientDense: boolean; lowSugar: boolean; light: boolean } | null; prepStyle: "variety" | "leftovers" | "batch" | null; sameBreakfast: boolean } | undefined> {
  const db = await getDb();
  const access = await requestHousehold(db);
  const [r] = await db.select().from(s.planSetups).where(eq(s.planSetups.householdId, access.householdId)).orderBy(desc(s.planSetups.id)).limit(1);
  if (!r) return undefined;
  const days = datesBetween(r.startDate, r.endDate).length;
  return { personIds: r.personIds, mealTypes: r.mealTypes as Slot[], cuisines: setupCuisines(r.cuisines, r.cuisineBalance), dinner: dinnerChoice(r.dinnerStyles, r.proteinRichDinners), maxActiveMin: r.maxActiveMin, weekdayMaxActiveMin: r.weekdayMaxActiveMin, weekendMaxActiveMin: r.weekendMaxActiveMin, days, healthFocus: r.healthFocus, prepStyle: r.prepStyle, sameBreakfast: r.sameBreakfast ?? false };
}

export async function groceryChecks(planId: number): Promise<{ checked: Set<string>; manual: { id: number; text: string; checked: boolean }[] }> {
  const db = await getDb();
  await requestPlan(db, planId);
  const ids = await ingredientIds();
  const rows = await db.select().from(s.groceryState).where(and(eq(s.groceryState.planId, planId), eq(s.groceryState.checked, true)));
  const manual = await db.select().from(s.groceryManual).where(eq(s.groceryManual.planId, planId));
  return {
    checked: new Set(rows.map((r) => ids.byId.get(r.ingredientId) ?? "")),
    manual: manual.map((m) => ({ id: m.id, text: m.text, checked: m.checked })),
  };
}

export interface SavedView {
  id: number;
  name: string;
  query: string;
  isDefault: boolean;
}

export async function getSavedViews(list: string): Promise<SavedView[]> {
  const db = await getDb();
  const access = await requestHousehold(db);
  return db.select({ id: s.savedViews.id, name: s.savedViews.name, query: s.savedViews.query, isDefault: s.savedViews.isDefault })
    .from(s.savedViews).where(and(eq(s.savedViews.list, list), eq(s.savedViews.householdId, access.householdId))).orderBy(s.savedViews.id);
}

/** The query string saved as this list's default view, or null. */
export async function getDefaultViewQuery(list: string): Promise<string | null> {
  const db = await getDb();
  return defaultViewQuery(db, list, (await requestHousehold(db)).householdId);
}

/** How each part of a meal is provided for one plan; a part not in the result is made. */
export async function getPartModes(planId: number): Promise<PartModes> {
  const db = await getDb();
  await requestPlan(db, planId);
  return readPartModes(db, planId);
}

/** Each routine one person chose (days, time of day, servings). The profile page lists them. */
export async function getPersonRoutines(personId: number): Promise<PersonRoutineView[]> {
  const db = await getDb();
  await requestPerson(db, personId);
  return readPersonRoutines(db, personId);
}

/** A person's routines scheduled on `date`'s weekday, ticked or not, for the morning card on Today. */
export async function getTodayRoutines(personId: number, date: string): Promise<TodayRoutine[]> {
  const db = await getDb();
  await requestPerson(db, personId);
  return readTodayRoutines(db, personId, date);
}

/** What a plan took from its people's routine choices when it was generated. */
export async function getPlanRoutines(planId: number): Promise<PlanRoutineView[]> {
  const db = await getDb();
  const { setup } = await requestPlan(db, planId);
  const rows = await readPlanRoutines(db, planId);
  if (rows.some((row) => !setup.personIds.includes(row.personId))) {
    throw new HouseholdAccessError("This plan contains routines outside its selected profiles.");
  }
  return rows;
}

/**
 * A plan's routines as the two things the rest of the app consumes: grocery references (items scaled by scheduled days and
 * people) and night-before inputs (one per person's choice). Empty when nobody chose a routine.
 */
export async function routineContext(view: { id: number; dates: string[] }): Promise<{ refs: PlanMealRef[]; inputs: RoutineInput[] }> {
  const choices = await getPlanRoutines(view.id);
  if (choices.length === 0) return { refs: [], inputs: [] };
  const catalog = catalogByHabit(getRoutineCatalog(getData()));
  return { refs: routineMealRefs(choices, view.dates, catalog), inputs: routineInputs(choices, view.dates, catalog) };
}

/** Items left to buy for a whole plan, counted the way the Groceries page counts them. */
export async function groceryProgress(view: PlanView): Promise<GroceryProgress> {
  const data = getData();
  const meals = dishesOf(view.slots);
  const { refs } = await routineContext(view);
  return groceryProgressFrom(meals, data.recipes, data.ingredients, (await groceryChecks(view.id)).checked, await getPartModes(view.id), refs);
}

// ---------- Reads that pages used to do themselves ----------

export interface HabitRow {
  id: number;
  slug: string;
  title: string;
  category: string;
  evidenceGrade: string;
  evidenceNote: string;
  sourceUrl: string | null;
  caution: string | null;
  defaultOn: boolean;
}

/** Every habit from the library, plus the ids this person ticked on `date`. */
export async function getHabitsFor(date: string, personId: number): Promise<{ habits: HabitRow[]; doneIds: Set<number> }> {
  const db = await getDb();
  await requestPerson(db, personId);
  const habits = await db.select().from(s.habits);
  const log = await db.select().from(s.habitLog).where(and(eq(s.habitLog.date, date), eq(s.habitLog.personId, personId)));
  return { habits, doneIds: new Set(log.filter((r) => r.done).map((r) => r.habitId)) };
}

/** Tick rows saved under the old `prep:{planId}:` key format, for the batch-cook sessions on the prep page. */
export async function getBatchPrepTicks(planId: number): Promise<{ taskKey: string; done: boolean }[]> {
  const db = await getDb();
  const { access } = await requestPlan(db, planId);
  return db.select({ taskKey: s.prepTaskState.taskKey, done: s.prepTaskState.done }).from(s.prepTaskState).where(and(
    eq(s.prepTaskState.householdId, access.householdId), like(s.prepTaskState.taskKey, `prep:${planId}:%`),
  ));
}

/** What a reset would delete, for the Settings page. */
export async function getResetCounts(): Promise<ResetCounts> {
  const db = await getDb();
  return resetCounts(db, (await requestHousehold(db)).householdId);
}

/** Every link saved on a recipe page, in display order, with video embeds worked out. See link-view.ts. */
export async function getRecipeLinks(recipeSlug: string): Promise<RecipeLinkView[]> {
  const db = await getDb();
  return recipeLinksFor(db, recipeSlug, (await requestHousehold(db)).householdId);
}

/** Which of the three after-plan steps are done. All three keys are always present. */
export async function getPlanMilestones(planId: number): Promise<PlanMilestones> {
  const db = await getDb();
  await requestPlan(db, planId);
  return readPlanMilestones(db, planId);
}
