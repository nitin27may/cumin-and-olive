import { currentPlan, followingPlan } from "../plan/current";
import { daysBetween } from "../plan/phase";
import { and, desc, eq, gt, inArray, isNull, like } from "drizzle-orm";
import type { Db } from "../db/client";
import * as s from "../db/schema";
import type { DataSet } from "../data/load";
import { buildNight } from "../prep/night";
import { effectivePrepDay } from "../prep/session";
import { datesBetween } from "../planner/dates";
import { isIsoWeekday } from "../planner/weekdays";
import { catalogByHabit, getRoutineCatalog } from "../routines/catalog";
import { routineInputs } from "../routines/schedule";
import { readPartModes } from "../server/part-state";
import { readPlanRoutines } from "../server/routine-state";

/** System traversal only: identities remain private and no request-selected household grants access. */
export async function reminderPeople(db: Db, now: Date) {
  return db.selectDistinct({ person: s.people, householdTimeZone: s.households.timeZone }).from(s.people)
    .innerJoin(s.householdMembers, and(
      eq(s.householdMembers.personId, s.people.id), eq(s.householdMembers.householdId, s.people.householdId),
    ))
    .innerJoin(s.households, eq(s.households.id, s.people.householdId))
    .innerJoin(s.authUsers, and(eq(s.authUsers.id, s.householdMembers.userId), eq(s.authUsers.emailVerified, true)))
    .innerJoin(s.authSessions, and(eq(s.authSessions.userId, s.authUsers.id), gt(s.authSessions.expiresAt, now)));
}

/** Read-only household projection: no global planner feedback or request-time tick migration. */
export async function householdReminderTasks(db: Db, data: DataSet, householdId: string, date: string): Promise<string[]> {
  return db.transaction((tx) => readHouseholdTasks(tx, data, householdId, date), {
    isolationLevel: "repeatable read", accessMode: "read only",
  });
}

/** How close the following plan has to be for its night-before tasks to count. */
const NEXT_PLAN_PREP_DAYS = 3;

async function readHouseholdTasks(db: Db, data: DataSet, householdId: string, date: string): Promise<string[]> {
  const plans = await db.select({ id: s.plans.id, startDate: s.planSetups.startDate, endDate: s.planSetups.endDate }).from(s.plans)
    .leftJoin(s.planSetups, and(eq(s.planSetups.id, s.plans.setupId), eq(s.planSetups.householdId, householdId)))
    .where(eq(s.plans.householdId, householdId)).orderBy(desc(s.plans.id));
  if (plans.some((plan) => plan.startDate === null || plan.endDate === null)) throw new Error("Reminder plan setup is outside its household.");
  const dated = plans.map((plan) => ({ id: plan.id, startDate: plan.startDate!, endDate: plan.endDate! }));
  const active = currentPlan(dated, date);
  if (!active) return [];
  const next = followingPlan(dated, active);
  const ids = next && daysBetween(date, next.startDate) <= NEXT_PLAN_PREP_DAYS ? [active.id, next.id] : [active.id];
  const tasks: string[] = [];
  for (const id of ids) tasks.push(...await readPlanTasks(db, data, householdId, id, date));
  return tasks;
}

async function readPlanTasks(db: Db, data: DataSet, householdId: string, planId: number, date: string): Promise<string[]> {
  const [row] = await db.select({ plan: s.plans, setup: s.planSetups }).from(s.plans)
    .innerJoin(s.planSetups, and(eq(s.planSetups.id, s.plans.setupId), eq(s.planSetups.householdId, householdId)))
    .where(and(eq(s.plans.id, planId), eq(s.plans.householdId, householdId)));
  // The id came from the household's own plan list a moment ago, inside the same snapshot.
  const { plan, setup } = row!;
  const ids = setup.personIds;
  const profiles = ids.length ? await db.select({ id: s.people.id }).from(s.people)
    .where(and(inArray(s.people.id, ids), eq(s.people.householdId, householdId))) : [];
  if (!ids.length || new Set(ids).size !== ids.length || profiles.length !== ids.length) {
    throw new Error("Reminder plan contains profiles outside its household.");
  }
  const slots = await db.select({ slot: s.planSlots, slug: s.recipes.slug }).from(s.planSlots)
    .innerJoin(s.recipes, eq(s.recipes.id, s.planSlots.recipeId)).where(and(eq(s.planSlots.planId, plan.id), isNull(s.planSlots.skip)));
  const portions = await db.select({ personId: s.planSlotPortions.personId, slotId: s.planSlotPortions.planSlotId, servings: s.planSlotPortions.servings })
    .from(s.planSlotPortions).innerJoin(s.planSlots, eq(s.planSlots.id, s.planSlotPortions.planSlotId))
    .where(eq(s.planSlots.planId, plan.id));
  const sides = await db.select({ slotId: s.planSlotSides.planSlotId, slug: s.recipes.slug, personId: s.planSlotSides.personId, servings: s.planSlotSides.servings })
    .from(s.planSlotSides).innerJoin(s.planSlots, eq(s.planSlots.id, s.planSlotSides.planSlotId))
    .innerJoin(s.recipes, eq(s.recipes.id, s.planSlotSides.recipeId)).where(eq(s.planSlots.planId, plan.id));
  const routines = await readPlanRoutines(db, plan.id);
  if ([...portions, ...sides, ...routines].some((entry) => !ids.includes(entry.personId))) {
    throw new Error("Reminder portions or routines are outside the selected household profiles.");
  }
  const { tasks } = buildNight({
    planId: plan.id, earliest: date, recipes: data.recipes,
    meals: slots.flatMap(({ slot, slug }) => {
      const meal = { date: slot.date, slot: slot.slot, leftover: slot.isLeftover };
      const sum = (rows: readonly { servings: number }[]) => rows.reduce((total, r) => total + r.servings, 0);
      const mine = sides.filter((side) => side.slotId === slot.id);
      return [
        { ...meal, recipeSlug: slug, servings: sum(portions.filter((portion) => portion.slotId === slot.id)) },
        ...[...new Set(mine.map((side) => side.slug))].map((recipeSlug) => ({ ...meal, recipeSlug, servings: sum(mine.filter((side) => side.slug === recipeSlug)) })),
      ];
    }),
    partModes: await readPartModes(db, plan.id),
    prepDay: effectivePrepDay(isIsoWeekday(setup.prepDay) ? setup.prepDay : null, setup.prepStyle),
    routines: routineInputs(routines, datesBetween(setup.startDate, setup.endDate), catalogByHabit(getRoutineCatalog(data))),
  });
  const ticks = await db.select({ key: s.prepTaskState.taskKey }).from(s.prepTaskState).where(and(
    eq(s.prepTaskState.householdId, householdId), eq(s.prepTaskState.date, date),
    like(s.prepTaskState.taskKey, `night:${plan.id}:%`), eq(s.prepTaskState.done, true),
  ));
  const done = new Set(ticks.map((tick) => tick.key));
  return tasks.filter((task) => task.dueDate === date && !done.has(task.key)).map((task) => `${task.text}, for ${task.forName}`);
}
