import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import * as s from "../db/schema";
import { withTx } from "../db/tx";
import type { Tx } from "../db/tx";
import type { PlannedSide, PlannedSlot, PlanWarning } from "../planner/types";
import { insertPlanSetup } from "./plan-setup";
import type { PlanSetupValues } from "./plan-setup";
import type { PlanRoutineRow } from "./routine-state";

/** Rows for one meal's sides, one per person per dish. */
function sideRows(planSlotId: number, sides: readonly PlannedSide[], recipeIds: ReadonlyMap<string, number>) {
  return sides.flatMap((side) => {
    const recipeId = recipeIds.get(side.recipeSlug);
    if (recipeId === undefined) throw new Error(`Cannot save plan: recipe "${side.recipeSlug}" is missing.`);
    return Object.entries(side.servings).map(([personId, servings]) => ({ planSlotId, recipeId, personId: Number(personId), servings }));
  });
}

/** Writes a meal's sides. The caller removes any previous ones first. */
export async function insertSides(tx: Pick<Db, "insert">, planSlotId: number, sides: readonly PlannedSide[], recipeIds: ReadonlyMap<string, number>): Promise<void> {
  const rows = sideRows(planSlotId, sides, recipeIds);
  if (rows.length) await tx.insert(s.planSlotSides).values(rows);
}

/** Three statements however long the plan is: meals, then every portion, then every side. */
async function insertSlots(tx: Tx, planId: number, slots: readonly PlannedSlot[], recipeIds: ReadonlyMap<string, number>): Promise<void> {
  if (!slots.length) return;
  const rows = slots.map((slot) => {
    const recipeId = recipeIds.get(slot.recipeSlug);
    if (recipeId === undefined) throw new Error(`Cannot save plan: recipe "${slot.recipeSlug}" is missing.`);
    return { planId, date: slot.date, slot: slot.slot, recipeId, locked: slot.locked, isLeftover: slot.isLeftover ?? false, reasons: slot.reasons };
  });
  // Ids are handed out in the order of the rows, so sorted they line up with the meals.
  const ids = (await tx.insert(s.planSlots).values(rows).returning({ id: s.planSlots.id })).map((row) => row.id).sort((a, b) => a - b);
  const portions = slots.flatMap((slot, i) => Object.entries(slot.servings).map(([personId, servings]) => ({ planSlotId: ids[i]!, personId: Number(personId), servings })));
  if (portions.length) await tx.insert(s.planSlotPortions).values(portions);
  const sides = slots.flatMap((slot, i) => sideRows(ids[i]!, slot.sides ?? [], recipeIds));
  if (sides.length) await tx.insert(s.planSlotSides).values(sides);
}

/** Only what cannot be worked out again from the saved meals is stored. */
const storedWarnings = (warnings: readonly PlanWarning[]) =>
  warnings.flatMap((w) => (w.type === "few_options" ? [{ date: w.date, slot: w.slot, options: w.options }] : []));

/** Setup, routine snapshot, meals and portions either all persist or all roll back. */
export async function persistNewPlan(
  db: Db,
  input: {
    setup: PlanSetupValues;
    seed: number;
    slots: readonly PlannedSlot[];
    routines: readonly PlanRoutineRow[];
    recipeIds: ReadonlyMap<string, number>;
    warnings?: readonly PlanWarning[];
  },
): Promise<number> {
  return withTx(db, async (tx) => {
    const setupId = await insertPlanSetup(tx, input.setup);
    const plan = (await tx.insert(s.plans).values({ householdId: input.setup.householdId, setupId, seed: input.seed, createdAt: input.setup.createdAt, warnings: storedWarnings(input.warnings ?? []) }).returning({ id: s.plans.id }))[0];
    if (input.routines.length) await tx.insert(s.planRoutines).values(input.routines.map((routine) => ({ ...routine, planId: plan!.id })));
    await insertSlots(tx, plan!.id, input.slots, input.recipeIds);
    return plan!.id;
  });
}

/** A failed replacement leaves the original meals, portions, locks and seed untouched. */
export async function persistRegeneratedPlan(
  db: Db,
  planId: number,
  seed: number,
  slots: readonly PlannedSlot[],
  recipeIds: ReadonlyMap<string, number>,
  warnings: readonly PlanWarning[] = [],
): Promise<void> {
  await withTx(db, async (tx) => {
    const plan = (await tx.select({ id: s.plans.id }).from(s.plans).where(eq(s.plans.id, planId)).for("update"))[0];
    if (!plan) throw new Error("Cannot regenerate plan: plan no longer exists.");
    // Skipped meals are the household's decision, so they survive like locked ones.
    await tx.delete(s.planSlots).where(and(eq(s.planSlots.planId, planId), eq(s.planSlots.locked, false), isNull(s.planSlots.skip)));
    await insertSlots(tx, planId, slots.filter((slot) => !slot.locked), recipeIds);
    // A locked meal keeps its recipe and portions, but whether it is now cooked or reheated depends on its new neighbours.
    for (const slot of slots.filter((x) => x.locked)) {
      await tx.update(s.planSlots).set({ isLeftover: slot.isLeftover ?? false })
        .where(and(eq(s.planSlots.planId, planId), eq(s.planSlots.date, slot.date), eq(s.planSlots.slot, slot.slot), eq(s.planSlots.locked, true)));
    }
    await tx.update(s.plans).set({ seed, warnings: storedWarnings(warnings) }).where(eq(s.plans.id, planId));
  });
}

export async function persistPlanDeletion(db: Db, planId: number): Promise<void> {
  await withTx(db, async (tx) => {
    const plan = (await tx.select({ setupId: s.plans.setupId }).from(s.plans).where(eq(s.plans.id, planId)).for("update"))[0];
    if (!plan) return;
    await tx.delete(s.plans).where(eq(s.plans.id, planId));
    await tx.delete(s.planSetups).where(eq(s.planSetups.id, plan.setupId));
  });
}

export async function persistIngredientPreferences(
  db: Db,
  personId: number,
  choices: readonly { ingredientId: number; kind: "like" | "avoid" }[],
): Promise<void> {
  await withTx(db, async (tx) => {
    await tx.select({ id: s.people.id }).from(s.people).where(eq(s.people.id, personId)).for("update");
    await tx.delete(s.preferences).where(and(eq(s.preferences.personId, personId), inArray(s.preferences.kind, ["like", "avoid"])));
    if (choices.length) await tx.insert(s.preferences).values(choices.map((choice) => ({ ...choice, personId })));
  });
}
