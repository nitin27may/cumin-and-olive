/**
 * Every dish on the plan, mains and sides alike, for whatever has to count food: groceries, prep, reminders, exports.
 * Pure and browser-safe.
 */

export interface PlannedMealLike {
  date: string;
  slot: string;
  recipeSlug: string;
  servings: Record<string, number>;
  sides?: readonly { recipeSlug: string; servings: Record<string, number> }[];
  isLeftover?: boolean;
}

export interface Dish {
  date: string;
  slot: string;
  recipeSlug: string;
  /** Servings for everyone eating it, added up. */
  servings: number;
  portions: Record<string, number>;
  /** True for a side, bread or accompaniment. */
  side: boolean;
  /** Eaten again from an earlier cook. */
  leftover: boolean;
}

const total = (portions: Record<string, number>) => Object.values(portions).reduce((a, b) => a + b, 0);

/** Each meal's main followed by its sides, in the order the meals were given. */
export function dishesOf(meals: readonly PlannedMealLike[]): Dish[] {
  return meals.flatMap((meal) => [meal, ...(meal.sides ?? [])].map((dish, i) => ({
    date: meal.date, slot: meal.slot, recipeSlug: dish.recipeSlug, servings: total(dish.servings), portions: dish.servings,
    side: i > 0, leftover: meal.isLeftover ?? false,
  })));
}
