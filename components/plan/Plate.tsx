import Link from "next/link";
import type { ReactNode } from "react";
import { portionText } from "@/lib/nutrition/portion";
import { plateTotals, type SideView } from "@/lib/plan/meal-amounts";
import type { ServingUnit } from "@/lib/schemas";

interface PlateMeal {
  proteinG: number;
  kcal: number;
  servings: Record<string, number>;
  servingG: number;
  unit: ServingUnit | null;
  sides?: readonly SideView[];
}

/**
 * What each person eats at one meal: the portion of the main, the portion of each side, and what the whole plate comes
 * to. Names are shown only when more than one person eats. `sideActions` adds controls under each side.
 */
export function Plate({ meal, people, recipeHref, sideActions }: {
  meal: PlateMeal; people: readonly { id: number; name: string }[]; recipeHref: (slug: string) => string;
  sideActions?: (side: SideView) => ReactNode;
}) {
  const shared = people.length > 1;
  const amounts = (dish: { servings: Record<string, number>; servingG: number; unit: ServingUnit | null }) => (
    <ul className="space-y-0.5">
      {people.map((person) => {
        const t = portionText(dish.servings[String(person.id)] ?? 0, dish.servingG, dish.unit);
        return (
          <li key={person.id}>
            {shared ? <span className="text-muted">{person.name}: </span> : null}
            <span className="font-semibold">{t.amount}</span>
            <span className="text-muted"> ({t.detail})</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
      {amounts(meal)}
      {meal.sides?.length ? (
        <div className="border-t border-line pt-2">
          <p className="font-semibold">With</p>
          <ul className="space-y-1.5">
            {meal.sides.map((side) => (
              <li key={side.slug}>
                <Link href={recipeHref(side.slug)} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline">{side.name}</Link>
                {amounts(side)}
                {sideActions?.(side)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ul className="space-y-0.5 border-t border-line pt-2 text-muted tabular-nums">
        {people.map((person) => {
          const total = plateTotals(meal, person.id);
          return (
            <li key={person.id}>
              {shared ? `${person.name} gets ` : "You get "}
              <strong className="text-fg">{Math.round(total.proteinG)} g</strong> protein · {Math.round(total.kcal)} kcal
            </li>
          );
        })}
      </ul>
    </div>
  );
}
