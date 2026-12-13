import { requirePageMember } from "@/lib/auth/access";
import { optionalPageMember } from "@/lib/auth/public-access";
import { AnonymousHome } from "@/components/AnonymousHome";
import { libraryPhotoManifest } from "@/lib/library-photos/manifest";
import { libraryHighlights } from "@/lib/library/anonymous";
import type { ReactNode } from "react";
import Link from "next/link";
import { DailyBasics } from "@/components/today/DailyBasics";
import { GroceryStatusCard } from "@/components/today/GroceryStatusCard";
import { MealsToday } from "@/components/today/MealsToday";
import { MorningRoutines } from "@/components/today/MorningRoutines";
import type { RoutineItem } from "@/components/today/MorningRoutines";
import { PersonSwitch } from "@/components/today/PersonSwitch";
import { PhaseCard } from "@/components/today/PhaseCard";
import type { SetupSummary } from "@/components/today/PhaseCard";
import { ProteinBars } from "@/components/today/ProteinBars";
import { SnackNow } from "@/components/today/SnackNow";
import { TonightCard } from "@/components/today/TonightCard";
import type { HabitView, MealView, PrepView, SnackView } from "@/components/today/types";
import { Card, EmptyState, LinkButton, PageTitle } from "@/components/ui";
import { SLOT_LABEL } from "@/lib/format";
import { currentPlan, followingPlan, lastEndedPlan } from "@/lib/plan/current";
import { dayPart, daysBetween, firstOpenTask, groupNightTasks, layoutFor, planPhase, shopByDate, showNextSteps } from "@/lib/plan/phase";
import type { PanelId } from "@/lib/plan/phase";
import { NextSteps } from "@/components/plan/NextSteps";
import { dietAllows } from "@/lib/planner/diet";
import { servingWeightG, portionText } from "@/lib/nutrition/portion";
import { energyShortKcal, plateTotals, sideViews } from "@/lib/plan/meal-amounts";
import { addDays, formatDay } from "@/lib/planner/dates";
import { recipeThumbs } from "@/lib/recipes/thumbs";
import { catalogByHabit, getRoutineCatalog } from "@/lib/routines/catalog";
import { routineDayTotals, withoutRoutineHabits } from "@/lib/routines/schedule";
import { summaryLine } from "@/lib/routines/view";
import { getData } from "@/lib/server/context";
import { getPhotoIndex } from "@/lib/server/queries";
import { loadNight } from "@/lib/server/prep";
import { getCandidates, getHabitsFor, getHouseholdSettings, getPersonRoutines, getPlanView, getTodayRoutines, groceryProgress, lastSetup, getPlanMilestones, listPeople, listPlans, proteinTargetOf, toPersonTarget } from "@/lib/server/queries";
import { localMinutes, todayISO } from "@/lib/server/time";
import { notCounted } from "@/lib/plan/meal-amounts";

export const dynamic = "force-dynamic";

const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack", "shake"];
/** How close the following plan has to be for its night-before tasks to show on Today. */
const NEXT_PLAN_PREP_DAYS = 3;

export default async function Home({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const publicMember = await optionalPageMember();
  if (!publicMember) return <AnonymousHome highlights={libraryHighlights(getData(), undefined, await libraryPhotoManifest())} />;
  const member = await requirePageMember();
  const { p } = await searchParams;
  const people = await listPeople();
  if (people.length === 0) {
    return (
      <>
        <PageTitle title="Welcome" sub="Plan a week of high-protein vegetarian meals in about a minute." />
        <EmptyState
          title="Start with a profile"
          body="Your height, weight and protein target size every portion. You can add more people later."
          action={<LinkButton href="/profiles/new?next=/plan/new">Add a profile</LinkButton>}
        />
      </>
    );
  }

  const person = member.role === "owner"
    ? people.find((x) => String(x.id) === p) ?? people.find((x) => x.id === member.personId)!
    : people.find((x) => x.id === member.personId)!;
  const data = getData();
  const photos = await getPhotoIndex();
  const household = await getHouseholdSettings();
  const now = new Date();
  const today = todayISO(now, household.timeZone);
  const part = dayPart(localMinutes(now, household.timeZone));
  const tomorrow = addDays(today, 1);
  const candidates = await getCandidates();
  // The plan is chosen by date, so planning next week leaves this week in place.
  const plans = await listPlans(500);
  const active = currentPlan(plans, today);
  const view = active ? await getPlanView(active.id, candidates) : undefined;
  const ended = view ? undefined : lastEndedPlan(plans, today);
  // A plan starting within a few days can already need soaking tonight.
  const next = active ? followingPlan(plans, active) : undefined;
  const nextView = next && daysBetween(today, next.startDate) <= NEXT_PLAN_PREP_DAYS ? await getPlanView(next.id, candidates) : undefined;

  // Night-before prep, grouped for Today. Overdue tasks are shown here as well as on the prep guide.
  const night = view ? await loadNight(view, today) : undefined;
  const nextNight = nextView ? await loadNight(nextView, today) : undefined;
  const nightTasks = [...(night?.tasks ?? []), ...(nextNight?.tasks ?? [])];
  const grouped = groupNightTasks(nightTasks, today);
  const toView = (t: (typeof nightTasks)[number]): PrepView => ({ key: t.key, text: t.text, forName: t.forName, dueDate: t.dueDate, done: t.done });
  const first = firstOpenTask(nightTasks);

  const grocery = view ? await groceryProgress(view) : undefined;
  const phase = planPhase(today, view ?? ended, grocery, first ? { text: first.text, forName: first.forName, dueDate: first.dueDate } : undefined);

  // Morning routines: what the person chose, which fall on today's weekday, and whether each is ticked.
  const catalog = getRoutineCatalog(data);
  const options = catalogByHabit(catalog);
  const chosen = await getPersonRoutines(person.id);
  const chosenCount = chosen.filter((r) => r.active).length;
  const routineItems: RoutineItem[] = (await getTodayRoutines(person.id, today)).flatMap((r) => {
    const o = options.get(r.habitSlug);
    return o ? [{ habitSlug: r.habitSlug, title: o.title, line: summaryLine(o), timeOfDay: r.timeOfDay, done: r.done, soakHours: o.soakHours, grade: o.grade, evidenceNote: o.evidenceNote, caution: o.caution }] : [];
  });
  const layout = layoutFor(phase.kind, part, chosenCount > 0);

  // Daily basics for the chosen person. A habit that is now a routine is shown in the routine card, not twice.
  const { habits: allHabitRows, doneIds: done } = await getHabitsFor(today, person.id);
  const habitRows = withoutRoutineHabits(allHabitRows, catalog);
  const habits: HabitView[] = habitRows
    .map((h) => ({
      slug: h.slug,
      title: h.title,
      grade: h.evidenceGrade as HabitView["grade"],
      note: h.evidenceNote,
      caution: h.caution,
      sourceUrl: h.sourceUrl,
      done: done.has(h.id),
      defaultOn: h.defaultOn && h.category !== "evening_prep_generic",
    }))
    .filter((h) => h.defaultOn || habitRows.find((r) => r.slug === h.slug)?.category !== "evening_prep_generic");

  // Snack ideas by time available, protein-dense first.
  const target = await toPersonTarget(person);
  const pool = candidates.filter((c) => c.mealSlots.includes("snack") && c.family !== "shakes" && c.perServing.protein_g >= 10 && dietAllows(c, [target]) && ![...target.avoided].some((a) => c.ingredients.has(a)));
  const rank = (max: number): SnackView[] =>
    pool
      .filter((c) => c.activeMin <= max)
      .sort((a, b) => b.perServing.protein_g / b.perServing.kcal - a.perServing.protein_g / a.perServing.kcal)
      .slice(0, 3)
      .map((c) => ({ slug: c.slug, name: c.name, proteinG: c.perServing.protein_g, kcal: c.perServing.kcal, minutes: c.activeMin, needsCooking: c.activeMin > 2 }));
  const snacks = { "0": rank(2), "5": rank(5), "10": rank(10) };

  // Meals for the focus day. If nothing is planned for today, show the next planned day instead of an empty screen.
  const byslug = new Map(candidates.map((c) => [c.slug, c]));
  const plannedDates = new Set((view?.slots ?? []).map((sl) => sl.date));
  const focusDate = plannedDates.has(today) ? today : ([...plannedDates].filter((d) => d > today).sort()[0] ?? today);
  const isToday = focusDate === today;
  const serving = (slug: string) => ({ servingG: servingWeightG(slug, data.recipes, data.ingredients), unit: data.recipes.get(slug)?.serving_unit ?? null });
  const mealsOn = (date: string): MealView[] =>
    (view?.slots ?? [])
      .filter((sl) => sl.date === date)
      .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
      .map((sl) => {
        const c = byslug.get(sl.recipeSlug);
        const sides = sideViews(sl.sides, (slug) => byslug.get(slug), serving);
        const plate = plateTotals({ proteinG: c?.perServing.protein_g ?? 0, kcal: c?.perServing.kcal ?? 0, servings: sl.servings, sides }, person.id);
        const own = serving(sl.recipeSlug);
        return {
          id: sl.id,
          slot: sl.slot,
          slug: sl.recipeSlug,
          name: c?.name ?? sl.recipeSlug,
          proteinG: plate.proteinG,
          kcal: plate.kcal,
          sides: sides.filter((side) => (side.servings[String(person.id)] ?? 0) > 0).map((side) => side.name),
          portion: portionText(sl.servings[String(person.id)] ?? 0, own.servingG, own.unit).amount,
          activeMin: c?.activeMin ?? 0,
          leftover: sl.isLeftover ?? false,
          image: photos.recipes.get(sl.recipeSlug) ?? null,
          thumbs: recipeThumbs(sl.recipeSlug, data.recipes, data.ingredients, photos.ingredients),
        };
      })
      .filter((m) => m.proteinG > 0 || m.kcal > 0);
  const meals = mealsOn(focusDate);
  const tomorrowFirst = mealsOn(tomorrow)[0];
  const preview = part === "evening" && tomorrowFirst ? { label: SLOT_LABEL[tomorrowFirst.slot] ?? tomorrowFirst.slot, name: tomorrowFirst.name } : null;

  // What each person's routines add on the focus day: its own line, never part of the protein bar.
  const routineChoices = (await Promise.all((view?.people ?? []).map(async (pp) => (await getPersonRoutines(pp.id)).filter((r) => r.active).map((r) => ({ habitSlug: r.habitSlug, days: r.days, servings: r.servings, personId: pp.id }))))).flat();
  const routineTotals = routineDayTotals(routineChoices, [focusDate], options, data.recipes, data.ingredients)[focusDate] ?? {};
  const leftOut = (view?.skipped ?? []).filter((sl) => sl.date === focusDate).length;
  const partDay = leftOut > 0;
  const dayOf = (personId: number) => view?.days.find((d) => d.date === focusDate && Number(d.personId) === personId);
  const bars = (view?.people ?? []).map((pp) => ({
    id: pp.id,
    name: pp.name,
    proteinG: dayOf(pp.id)?.proteinG ?? 0,
    kcal: dayOf(pp.id)?.kcal ?? 0,
    lowEnergy: !partDay && energyShortKcal(dayOf(pp.id)) > 0,
    targetG: proteinTargetOf(pp),
    note: partDay ? notCounted(leftOut) : undefined,
    routines: routineTotals[pp.id] ? { proteinG: routineTotals[pp.id]!.protein_g, kcal: routineTotals[pp.id]!.kcal } : null,
  }));

  const lastSet = await lastSetup();
  const setup: SetupSummary | undefined = lastSet ? { days: lastSet.days, mealTypes: lastSet.mealTypes.map((m) => SLOT_LABEL[m]?.toLowerCase() ?? m), people: lastSet.personIds.length } : undefined;
  const shopBy = view && phase.kind !== "no-plan" ? shopByDate(today, view.startDate, first?.dueDate, view.shoppingDay) : null;

  const milestones = view ? await getPlanMilestones(view.id) : null;
  const strip = view && milestones && showNextSteps(phase.kind, milestones) ? { planId: view.id, milestones } : null;

  const planHasMeals = phase.kind === "mid-plan" || phase.kind === "last-two-days";
  const panels: Record<PanelId, ReactNode> = {
    hero: (
      <PhaseCard locale={household.locale} phase={phase} setup={setup}>
        {planHasMeals ? <ProteinBars people={bars} caption={isToday ? "Protein planned for today" : `Protein planned for ${formatDay(focusDate, household.locale).long}`} /> : null}
      </PhaseCard>
    ),
    morning: <MorningRoutines key={`${person.id}-${today}-${part === "morning"}`} date={today} personId={person.id} items={routineItems} chosenCount={chosenCount} defaultOpen={part === "morning"} />,
    grocery: grocery ? <GroceryStatusCard locale={household.locale} progress={grocery} shopBy={shopBy} today={today} /> : null,
    meals: planHasMeals ? <MealsToday title={isToday ? "Today's meals" : `Meals on ${formatDay(focusDate, household.locale).long}`} meals={meals} planId={view?.id} eater={person.name} /> : null,
    tonight: view ? <TonightCard tonight={grouped.tonight.map(toView)} overdue={grouped.overdue.map(toView)} preview={preview} today={today} /> : null,
    basics: <DailyBasics key={`${person.id}-${part === "morning"}`} date={today} personId={person.id} habits={habits} defaultOpen={part === "morning"} />,
    snack: <SnackNow snacks={snacks} />,
    links: view ? (
      <Card>
        <h2 className="text-lg font-semibold">{view.name || "Current plan"}</h2>
        <p className="text-sm text-muted">{formatDay(view.startDate, household.locale).long} to {formatDay(view.endDate, household.locale).long}, {view.dates.length} days</p>
        <LinkButton href={`/plan/${view.id}`} variant="secondary" className="mt-3 w-full">Open plan</LinkButton>
        {next ? <p className="mt-3 text-sm text-muted">Next: <Link href={`/plan/${next.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary">{next.name || `from ${formatDay(next.startDate, household.locale).long}`}</Link></p> : null}
        <LinkButton href="/plans" variant="ghost" className="mt-1 w-full">All plans</LinkButton>
      </Card>
    ) : null,
  };

  const render = (ids: PanelId[]) => ids.map((id) => (panels[id] ? <div key={id}>{panels[id]}</div> : null));

  return (
    <>
      <PageTitle title="Today" sub={`${formatDay(today, household.locale).long}. ${person.name}: ${proteinTargetOf(person)} g protein a day`} action={phase.kind === "no-plan" ? undefined : <LinkButton href="/plan/new" variant={phase.kind === "last-two-days" ? "secondary" : "primary"}>New plan</LinkButton>} />
      <PersonSwitch people={people.filter((x) => member.role === "owner" || x.id === member.personId).map((x) => ({ id: x.id, name: x.name }))} activeId={person.id} />
      {!view && plans.length ? <p className="px-4 pb-2"><Link href="/plans" className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline">See your earlier plans</Link></p> : null}
      <div className="space-y-4 px-4 pb-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6 lg:space-y-0 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          {strip ? <NextSteps planId={strip.planId} milestones={strip.milestones} /> : null}
          {render(layout.main)}
        </div>
        <aside aria-label="Shopping, basics and snacks" className="space-y-4">{render(layout.side)}</aside>
      </div>
    </>
  );
}
