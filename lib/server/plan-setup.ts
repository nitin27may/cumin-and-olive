import * as s from "../db/schema";
import type { Tx } from "../db/tx";
import { balanceForCuisines, type CuisineChoice } from "../planner/cuisine";
import { isIsoWeekday } from "../planner/weekdays";
import type { DishStyle } from "../schemas";

/** Relative imports only, so tests can run this against an in-memory database. */

export interface PlanSetupValues {
  householdId?: string;
  personIds: number[];
  startDate: string;
  endDate: string;
  mealTypes: string[];
  /** The cuisines asked for; empty means all. */
  cuisines?: CuisineChoice[];
  /** Only for rows written without `cuisines`, as before there were choices. */
  cuisineBalance?: number;
  /** Dinner only. Empty or omitted means any dinner. */
  dinnerStyles?: DishStyle[];
  proteinRichDinners?: boolean;
  maxActiveMin: number | null;
  weekdayMaxActiveMin?: number | null;
  weekendMaxActiveMin?: number | null;
  healthFocus: { nutrientDense: boolean; lowSugar: boolean; light: boolean };
  prepStyle: "variety" | "leftovers" | "batch";
  /** ISO weekdays 1 to 7. Anything else is stored as none. */
  shoppingDay?: number | null;
  prepDay?: number | null;
  pinnedRecipes?: string[];
  sameBreakfast?: boolean;
  createdAt: string;
}

/** Stores a plan's setup, including the optional shopping and prep weekdays. Runs inside the caller's transaction. */
export async function insertPlanSetup(tx: Tx, v: PlanSetupValues): Promise<number> {
  const row = (await tx
    .insert(s.planSetups)
    .values({
      householdId: v.householdId,
      personIds: v.personIds,
      startDate: v.startDate,
      endDate: v.endDate,
      mealTypes: v.mealTypes,
      cuisines: v.cuisines ?? null,
      cuisineBalance: v.cuisines ? balanceForCuisines(v.cuisines) : (v.cuisineBalance ?? 0.6),
      dinnerStyles: v.dinnerStyles ?? null,
      proteinRichDinners: v.proteinRichDinners ?? null,
      maxActiveMin: v.maxActiveMin,
      weekdayMaxActiveMin: v.weekdayMaxActiveMin ?? null,
      weekendMaxActiveMin: v.weekendMaxActiveMin ?? null,
      healthFocus: v.healthFocus,
      prepStyle: v.prepStyle,
      shoppingDay: isIsoWeekday(v.shoppingDay) ? v.shoppingDay : null,
      prepDay: isIsoWeekday(v.prepDay) ? v.prepDay : null,
      pinnedRecipes: v.pinnedRecipes ?? [],
      sameBreakfast: v.sameBreakfast ?? false,
      createdAt: v.createdAt,
    })
    .returning({ id: s.planSetups.id }))[0];
  return row!.id;
}
