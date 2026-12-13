import { eq, inArray } from "drizzle-orm";
import type { HouseholdAccess } from "../auth/household-access";
import type { Db } from "../db/client";
import * as s from "../db/schema";
import { addDays } from "../planner/dates";
import { daysBetween } from "../plan/phase";
import { mutateHouseholdPlan } from "./household-plans";

/**
 * Copies a plan onto new dates: the same setup, meals, sides, portions, locks and routines, day for day. Skips are a one-off
 * and are not copied, so every meal in the copy is cooked. The original is not changed.
 */
export async function repeatHouseholdPlan(db: Db, access: HouseholdAccess, planId: number, startDate: string, createdAt: string): Promise<number> {
  return mutateHouseholdPlan(db, access, planId, async (tx) => {
    const [row] = await tx.select({ plan: s.plans, setup: s.planSetups }).from(s.plans)
      .innerJoin(s.planSetups, eq(s.planSetups.id, s.plans.setupId)).where(eq(s.plans.id, planId));
    const { setup, plan } = row!;
    const offset = daysBetween(setup.startDate, startDate);
    const shift = (date: string) => addDays(date, offset);

    const { id: _setupId, ...setupValues } = setup;
    const [newSetup] = await tx.insert(s.planSetups)
      .values({ ...setupValues, startDate, endDate: shift(setup.endDate), createdAt }).returning({ id: s.planSetups.id });
    const [copy] = await tx.insert(s.plans)
      .values({
        householdId: plan.householdId, setupId: newSetup!.id, seed: plan.seed, createdAt,
        // The same meals, so the same thin days, on their new dates.
        warnings: plan.warnings?.map((w) => ({ ...w, date: shift(w.date) })) ?? null,
      }).returning({ id: s.plans.id });

    const slots = await tx.select().from(s.planSlots).where(eq(s.planSlots.planId, planId)).orderBy(s.planSlots.date, s.planSlots.id);
    const portions = slots.length
      ? await tx.select().from(s.planSlotPortions).where(inArray(s.planSlotPortions.planSlotId, slots.map((x) => x.id)))
      : [];
    const sides = slots.length
      ? await tx.select().from(s.planSlotSides).where(inArray(s.planSlotSides.planSlotId, slots.map((x) => x.id)))
      : [];
    if (slots.length) {
      const added = await tx.insert(s.planSlots)
        .values(slots.map(({ id: _id, skip: _skip, ...slot }) => ({ ...slot, planId: copy!.id, date: shift(slot.date) })))
        .returning({ id: s.planSlots.id });
      // Ids are handed out in the order of the rows, so sorted they line up with the originals.
      const ids = added.map((row) => row.id).sort((a, b) => a - b);
      const copyOf = new Map(slots.map((slot, i) => [slot.id, ids[i]!]));
      if (portions.length) await tx.insert(s.planSlotPortions).values(portions.map((p) => ({ ...p, planSlotId: copyOf.get(p.planSlotId)! })));
      if (sides.length) await tx.insert(s.planSlotSides).values(sides.map((x) => ({ ...x, planSlotId: copyOf.get(x.planSlotId)! })));
    }
    const routines = await tx.select().from(s.planRoutines).where(eq(s.planRoutines.planId, planId));
    if (routines.length) await tx.insert(s.planRoutines).values(routines.map((routine) => ({ ...routine, planId: copy!.id })));
    return copy!.id;
  });
}
