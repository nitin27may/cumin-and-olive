import { buildPlanExport, type PlanExport } from "@/lib/export/model";
import { effectivePrepDay } from "@/lib/prep/session";
import { getData } from "./context";
import { catalogByHabit, getRoutineCatalog } from "@/lib/routines/catalog";
import { getHouseholdSettings, getPartModes, getPlanRoutines, getPlanView, proteinTargetOf } from "./queries";
import { todayISO } from "./time";

export async function getPlanExport(planId: number): Promise<PlanExport | undefined> {
  const view = await getPlanView(planId);
  if (!view) return undefined;
  const data = getData();
  const household = await getHouseholdSettings();
  return buildPlanExport({
    startDate: view.startDate,
    endDate: view.endDate,
    generatedOn: todayISO(new Date(), household.timeZone),
    locale: household.locale,
    paper: household.paper,
    people: view.people.map((p) => ({ id: p.id, name: p.name, proteinTargetG: proteinTargetOf(p), kcalTarget: p.kcalTarget ?? null })),
    slots: view.slots.map((s) => ({ date: s.date, slot: s.slot, recipeSlug: s.recipeSlug, servings: s.servings, sides: s.sides, isLeftover: s.isLeftover })),
    recipes: data.recipes,
    ingredients: data.ingredients,
    micros: data.micros,
    partModes: await getPartModes(planId),
    prepDay: effectivePrepDay(view.prepDay, view.input.prepStyle),
    routines: { choices: await getPlanRoutines(planId), catalog: catalogByHabit(getRoutineCatalog(data)) },
  });
}
