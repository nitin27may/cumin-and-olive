import { requirePageMember } from "@/lib/auth/access";
import { servingWeightG } from "@/lib/nutrition/portion";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PlanClient } from "@/components/PlanClient";
import type { PlanSlotView } from "@/components/PlanClient";
import { addDays, formatDay, nextMonday } from "@/lib/planner/dates";
import { overlapping } from "@/lib/plan/current";
import { sideViews } from "@/lib/plan/meal-amounts";
import { isCompleteDinner } from "@/lib/planner/dinner-style";
import { dietAllows } from "@/lib/planner/diet";
import { warningSentences } from "@/lib/plan/warnings";
import { getRoutineCatalog } from "@/lib/routines/catalog";
import { planRoutineRows } from "@/lib/routines/view";
import { recipeThumbs } from "@/lib/recipes/thumbs";
import { getData } from "@/lib/server/context";
import { getCandidates, getHouseholdSettings, getPlanMilestones, getPlanRoutines, getPlanView, listPlans, planAvailable, proteinTargetOf } from "@/lib/server/queries";
import { todayISO } from "@/lib/server/time";
import { getPhotoIndex } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Your plan" };
export const dynamic = "force-dynamic";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageMember();
  const { id } = await params;
  const planId = Number(id);
  // Answered before the skeleton is sent: once streaming starts the response is already 200.
  if (!(await planAvailable(planId))) notFound();
  // Not a loading.tsx for the same reason.
  return (
    <Suspense key={planId} fallback={<PageSkeleton title="Your plan" />}>
      <Plan planId={planId} />
    </Suspense>
  );
}

async function Plan({ planId }: { planId: number }) {
  const view = await getPlanView(planId);
  if (!view) notFound();
  const candidates = await getCandidates(view.people.map((p) => p.id));
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const data = getData();
  const photos = await getPhotoIndex();

  const serving = (slug: string) => ({ servingG: servingWeightG(slug, data.recipes, data.ingredients), unit: data.recipes.get(slug)?.serving_unit ?? null });

  // Skipped meals are shown in place, so they can be put back.
  const slots: PlanSlotView[] = [...view.slots.map((s) => ({ ...s, skip: null })), ...view.skipped].map((s) => {
    const c = byslug.get(s.recipeSlug);
    return {
      id: s.id,
      date: s.date,
      slot: s.slot,
      recipeSlug: s.recipeSlug,
      recipeName: c?.name ?? s.recipeSlug,
      proteinG: c?.perServing.protein_g ?? 0,
      kcal: c?.perServing.kcal ?? 0,
      activeMin: c?.activeMin ?? 0,
      locked: s.locked,
      servings: s.servings,
      image: photos.recipes.get(s.recipeSlug) ?? null,
      thumbs: recipeThumbs(s.recipeSlug, data.recipes, data.ingredients, photos.ingredients),
      dense: c?.nutrientDense ?? false,
      lowSugar: c?.lowSugar ?? false,
      light: c?.light ?? false,
      leftover: s.isLeftover ?? false,
      skip: s.skip,
      reasons: s.reasons,
      ...serving(s.recipeSlug),
      sides: sideViews(s.sides, (slug) => byslug.get(slug), serving),
      completeDinner: !!c && isCompleteDinner(c, s.slot, view.input.dinner),
      offDiet: [s, ...(s.sides ?? [])].some((dish) => {
        const found = byslug.get(dish.recipeSlug);
        return !!found && !dietAllows(found, view.input.people);
      }),
    };
  });
  // Each recipe's make-ahead work is done once, however many slots use it. Parts set to Have or Buy are not subtracted.
  const makeAheadWeekMin = [...new Set(view.slots.flatMap((s) => [s.recipeSlug, ...(s.sides ?? []).map((side) => side.recipeSlug)]))].reduce((sum, slug) => sum + (byslug.get(slug)?.makeAheadMin ?? 0), 0);
  const routineRows = planRoutineRows(await getPlanRoutines(planId), getRoutineCatalog(data));
  const household = await getHouseholdSettings();
  const today = todayISO(new Date(), household.timeZone);
  const others = (await listPlans(500)).filter((x) => x.id !== planId);
  const clashes = view.endDate < today ? [] : overlapping(others, view.startDate, view.endDate);
  const notes = [
    ...warningSentences(view.warnings, view.people, (slug) => byslug.get(slug)?.name ?? data.recipes.get(slug)?.name ?? slug, (slug) => data.ingredients.get(slug)?.name ?? slug, household.locale),
    // Two unnamed plans over the same days read the same, so one sentence stands for both.
    ...[...new Set(clashes.map((x) => `${x.name || "Another plan"}, ${formatDay(x.startDate, household.locale).long} to ${formatDay(x.endDate, household.locale).long}, covers some of the same days. Today follows the newest plan for a day.`))].map((text) => ({ text })),
  ];
  // The next free Monday: after every saved plan, and never in the past.
  const lastDay = [view.endDate, ...others.map((x) => x.endDate), addDays(today, -1)].sort().at(-1)!;
  const repeatStart = nextMonday(addDays(lastDay, 1));
  const startIndex = Math.max(0, view.dates.indexOf(today));

  return (
    <PlanClient
      planId={planId}
      name={view.name}
      notes={notes}
      ended={view.endDate < today}
      repeatStart={repeatStart}
      startIndex={startIndex}
      dates={view.dates.map((iso) => ({ iso, ...formatDay(iso, household.locale), dayNum: iso.slice(8) }))}
      mealTypes={view.mealTypes}
      people={view.people.map((p) => ({ id: p.id, name: p.name, target: proteinTargetOf(p) }))}
      days={view.days.map((d) => ({ date: d.date, personId: Number(d.personId), proteinG: d.proteinG, kcal: d.kcal, energyTargetKcal: d.energyTargetKcal, energyFloorKcal: d.energyFloorKcal }))}
      slots={slots}
      makeAheadWeekMin={makeAheadWeekMin}
      routines={routineRows}
      milestones={await getPlanMilestones(planId)}
      allRecipes={candidates.filter((c) => dietAllows(c, view.input.people)).map((c) => ({ slug: c.slug, name: c.name, proteinG: c.perServing.protein_g, activeMin: c.activeMin, slots: c.family === "shakes" ? ["shake"] : [...c.mealSlots] })).sort((a, b) => a.name.localeCompare(b.name))}
    />
  );
}
