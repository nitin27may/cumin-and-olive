import type { Metadata } from "next";
import Link from "next/link";
import { AnonymousPlan } from "@/components/AnonymousDevicePanels";
import { Card, EmptyState, LinkButton, PageTitle, Pill } from "@/components/ui";
import { requirePageMember } from "@/lib/auth/access";
import { optionalPageMember } from "@/lib/auth/public-access";
import { hasSessionCookie } from "@/lib/auth/session-cookie";
import { currentPlan, overlapping, planTiming } from "@/lib/plan/current";
import { formatDay } from "@/lib/planner/dates";
import { getHouseholdSettings, listPeople, listPlans } from "@/lib/server/queries";
import { todayISO } from "@/lib/server/time";

export const metadata: Metadata = { title: "Plans" };
export const dynamic = "force-dynamic";

const GROUPS = [
  { timing: "current", title: "Now" },
  { timing: "upcoming", title: "Coming up" },
  { timing: "past", title: "Past" },
] as const;

export default async function PlansPage() {
  if (!await optionalPageMember() && !await hasSessionCookie()) {
    return <AnonymousPlan title="Plans" sub="A week of high-protein vegetarian meals in about a minute." heading="No plan yet" body="Choose how many days and which meals, and the planner sizes each portion to a protein target. Sign in to open plans you saved." />;
  }
  await requirePageMember();
  const household = await getHouseholdSettings();
  const today = todayISO(new Date(), household.timeZone);
  const plans = await listPlans(500);
  const people = await listPeople();
  const active = currentPlan(plans, today);
  const range = (p: { startDate: string; endDate: string }) => `${formatDay(p.startDate, household.locale).long} to ${formatDay(p.endDate, household.locale).long}`;
  const names = (ids: readonly number[]) => ids.map((id) => people.find((x) => x.id === id)?.name).filter(Boolean).join(", ");

  return (
    <>
      <PageTitle title="Plans" sub="Today and the grocery list follow the dates." action={plans.length === 0 ? undefined : <LinkButton href="/plan/new">New plan</LinkButton>} />
      <div className="space-y-6 px-4 pb-6">
        {plans.length === 0 ? <EmptyState title="No plans yet" body="Make a plan and it is listed here." action={<LinkButton href="/plan/new">Make a plan</LinkButton>} /> : null}
        {GROUPS.map((group) => {
          const rows = plans.filter((p) => planTiming(p, today) === group.timing)
            .sort((a, b) => (group.timing === "past" ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)));
          if (!rows.length) return null;
          return (
            <section key={group.timing} aria-label={group.title}>
              <h2 className="mb-2 text-lg font-semibold">{group.title}</h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {rows.map((plan) => {
                  const clash = group.timing !== "past" && overlapping(plans.filter((x) => x.id !== plan.id), plan.startDate, plan.endDate).length > 0;
                  return (
                    <li key={plan.id}>
                      <Card className="h-full space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{plan.name || range(plan)}</h3>
                          {plan.id === active?.id ? <Pill tone="ok">On Today</Pill> : null}
                          {clash ? <Pill tone="warn">Overlaps another plan</Pill> : null}
                        </div>
                        <p className="text-sm text-muted [overflow-wrap:anywhere]">{plan.name ? `${range(plan)}. ` : ""}{names(plan.personIds)}</p>
                        <div className="flex flex-wrap gap-2">
                          <LinkButton href={`/plan/${plan.id}`} variant="secondary">Open plan</LinkButton>
                          {group.timing === "past" ? null : <Link href={`/groceries?plan=${plan.id}`} className="inline-flex min-h-11 items-center px-2 font-semibold text-primary underline-offset-2 hover:underline">Groceries</Link>}
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
