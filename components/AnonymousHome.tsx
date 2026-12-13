import Link from "next/link";
import { HomeStart } from "@/components/HomeStart";
import { KeepPlansCard } from "@/components/KeepPlansCard";
import { Card, PageTitle } from "@/components/ui";
import type { RecipeCardData } from "@/lib/filters/recipes";
import { BRAND } from "@/lib/brand";

const STEPS = [
  ["Set a target", "Enter a protein target, or let the planner suggest one from height and weight."],
  ["Pick days and meals", "Choose how many days, which meals, and how long you want to spend cooking."],
  ["Shop and cook", "The plan builds a grocery list, night-before prep and a method with cues for every step."],
];

/** The signed-out Plan tab: the same layout as a member's Today page, with a call to make a plan and no household data. */
export function AnonymousHome({ highlights }: { highlights: RecipeCardData[] }) {
  return (
    <>
      <PageTitle title="Plan your week" sub={`${BRAND.tagline} Vegetarian meals sized to your protein target.`} />
      <div className="space-y-4 px-4 pb-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6 lg:space-y-0 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          <HomeStart />
          <section aria-labelledby="ideas">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 id="ideas" className="text-lg font-semibold">High-protein ideas</h2>
              <Link href="/recipes" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">All recipes</Link>
            </div>
            <ul className="grid grid-cols-2 gap-3">
              {highlights.map((r) => (
                <li key={r.slug}>
                  <Link href={`/recipes/${r.slug}`} className="block h-full rounded-card border border-line bg-surface p-3 hover:border-primary sm:p-4">
                    <h3 className="break-words font-semibold leading-snug">{r.name}</h3>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums">{Math.round(r.proteinG)}<span className="ml-1 text-sm font-medium text-muted">g protein</span></p>
                    <p className="text-sm text-muted tabular-nums">{Math.round(r.kcal)} kcal, {r.activeMin} min active</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <aside aria-label="How it works" className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">How it works</h2>
            <ol className="mt-3 space-y-3">
              {STEPS.map(([title, body], i) => (
                <li key={title} className="flex gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primarysoft font-display font-bold text-primary">{i + 1}</span>
                  <div><p className="font-semibold">{title}</p><p className="text-sm text-muted">{body}</p></div>
                </li>
              ))}
            </ol>
          </Card>
          <KeepPlansCard />
        </aside>
      </div>
    </>
  );
}
