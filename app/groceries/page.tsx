import { requirePageMember } from "@/lib/auth/access";
import { optionalPageMember } from "@/lib/auth/public-access";
import { hasSessionCookie } from "@/lib/auth/session-cookie";
import { AnonymousGroceries } from "@/components/AnonymousDevicePanels";
import type { Metadata } from "next";
import Link from "next/link";
import { todayISO } from "@/lib/server/time";
import { GroceryClient } from "@/components/GroceryClient";
import type { GroceryLineView } from "@/components/GroceryClient";
import { EmptyState, LinkButton, PageTitle } from "@/components/ui";
import { buildCookedGroceryList, buildGroceryList } from "@/lib/grocery/aggregate";
import { addDays, datesBetween, formatDay } from "@/lib/planner/dates";
import { buildPrepGuide, effectivePrepDay } from "@/lib/prep/session";
import { catalogByHabit, getRoutineCatalog } from "@/lib/routines/catalog";
import { routineMealRefs } from "@/lib/routines/schedule";
import { getData } from "@/lib/server/context";
import { mealsOf } from "@/lib/server/prep";
import { getHouseholdSettings, getPartModes, getPlanRoutines, getPlanView, groceryChecks, currentPlanId, listPlans } from "@/lib/server/queries";
import { getPhotoIndex } from "@/lib/server/queries";

export const metadata: Metadata = { title: "Groceries" };
export const dynamic = "force-dynamic";

export default async function GroceriesPage({ searchParams }: { searchParams: Promise<{ plan?: string; w?: string }> }) {
  if (!await optionalPageMember() && !await hasSessionCookie()) {
    return <AnonymousGroceries title="Groceries" heading="Your grocery list builds from a plan" body="Make a plan and the list is grouped by aisle, with amounts rounded up. Sign in to see lists you already saved." />;
  }
  await requirePageMember();
  const sp = await searchParams;
  const planId = sp.plan && Number.isInteger(Number(sp.plan)) ? Number(sp.plan) : await currentPlanId();
  const view = planId ? await getPlanView(planId) : undefined;
  const plans = await listPlans(500);
  if (!view) {
    // Only "every plan is over" is worth saying when no particular plan was asked for.
    const over = sp.plan === undefined && plans.length > 0;
    return (
      <>
        <PageTitle title="Groceries" />
        <EmptyState title={over ? "Nothing to shop for" : "No list yet"} body={over ? "Your saved plans are over. Make a new one, or repeat an earlier one." : "Make a plan and the shopping list is built from it, grouped by aisle."} action={<LinkButton href={over ? "/plans" : "/plan/new"}>{over ? "See your plans" : "Make a plan"}</LinkButton>} />
      </>
    );
  }

  const data = getData();
  const household = await getHouseholdSettings();
  const today = todayISO(new Date(), household.timeZone);
  const weeksCount = Math.ceil(view.dates.length / 7);
  const w = sp.w === undefined ? -1 : Math.min(weeksCount - 1, Math.max(0, Number(sp.w) || 0));
  const from = w < 0 ? view.startDate : addDays(view.startDate, w * 7);
  const to = w < 0 ? view.endDate : [addDays(view.startDate, w * 7 + 6), view.endDate].sort()[0]!;
  // A week lists what is cooked in it, which is not always what is eaten in it: a pot cooked on Sunday for Monday is
  // bought the week before. The whole plan is simply every meal.
  const partModes = await getPartModes(view.id);
  const routines = routineMealRefs(await getPlanRoutines(view.id), datesBetween(from, to), catalogByHabit(getRoutineCatalog(data)));
  const meals = mealsOf(view);
  const list = w < 0
    ? buildGroceryList(meals, data.recipes, data.ingredients, partModes, routines)
    : buildCookedGroceryList(
        buildPrepGuide(meals, data.recipes, { earliest: view.startDate, partModes, prepDay: effectivePrepDay(view.prepDay, view.input.prepStyle) })
          .events.filter((e) => e.cookDate >= from && e.cookDate <= to),
        data.recipes, data.ingredients, partModes, routines,
      );
  const state = await groceryChecks(view.id);
  const photos = await getPhotoIndex();
  const lines: GroceryLineView[] = list.lines.map((l) => ({
    slug: l.ingredient,
    name: l.name,
    state: l.state,
    aisle: l.aisle,
    image: photos.ingredients.get(l.ingredient) ?? null,
    needG: l.grams,
    buyG: l.buyGrams,
    packs: l.packs,
    pantry: l.isPantryStaple,
    recipes: l.recipes.map((r) => data.recipes.get(r)?.name ?? r),
    checked: state.checked.has(l.ingredient),
  }));

  const weeks =
    weeksCount > 1
      ? [{ label: "Whole plan", href: `/groceries?plan=${view.id}`, active: w < 0 }, ...Array.from({ length: weeksCount }, (_, i) => ({ label: `Week ${i + 1}`, href: `/groceries?plan=${view.id}&w=${i}`, active: w === i }))]
      : [];

  return (
    <>
      <PageTitle title="Groceries" sub={w < 0 ? "Amounts are rounded up so you do not run short." : "For what you cook this week. Amounts are rounded up so you do not run short."} />
      {plans.some((x) => x.id !== view.id && x.endDate >= today) ? (
        <p className="flex flex-wrap items-center gap-x-3 px-4 pb-1 text-sm">
          <span className="text-muted">Shop for another plan:</span>
          {plans.filter((x) => x.id !== view.id && x.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate)).map((x) => (
            <Link key={x.id} href={`/groceries?plan=${x.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline">{x.name || `${formatDay(x.startDate, household.locale).long} to ${formatDay(x.endDate, household.locale).long}`}</Link>
          ))}
        </p>
      ) : null}
      <GroceryClient
        key={`${view.id}-${w}`}
        planId={view.id}
        rangeLabel={`${formatDay(from, household.locale).long} to ${formatDay(to, household.locale).long}`}
        weeks={weeks}
        lines={lines}
        singleUse={list.singleUseItems}
        manual={state.manual}
      />
    </>
  );
}
