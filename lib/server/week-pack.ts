import type { PlanExport } from "@/lib/export/model";
import type { WeekPackData } from "@/lib/export/week-pack-model";
import { effectivePrepDay } from "@/lib/prep/session";
import { mealsOf } from "./prep";
import { getPartModes, getPlanView, groceryChecks, routineContext } from "./queries";

/**
 * What the week pack needs beyond the export model. Read-only, and household scoping comes from getPlanView, so another
 * household's plan is simply not found.
 */
export async function getWeekPackData(planId: number, plan: PlanExport): Promise<WeekPackData | undefined> {
  const view = await getPlanView(planId);
  if (!view) return undefined;
  const { checked, manual } = await groceryChecks(view.id);
  return {
    planId: view.id,
    plan,
    meals: mealsOf(view),
    prepDay: effectivePrepDay(view.prepDay, view.input.prepStyle),
    partModes: await getPartModes(view.id),
    routines: (await routineContext(view)).inputs,
    manual,
    ticked: checked,
  };
}
