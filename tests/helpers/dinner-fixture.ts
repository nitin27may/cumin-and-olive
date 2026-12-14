import type { DataSet } from "../../lib/data/load";
import type { DishStyle } from "../../lib/schemas";

/** A few library recipes given a dinner style, so these tests do not depend on which recipes carry one in /data. */
export const STYLED: Record<DishStyle, string[]> = {
  "grain-bowl": ["falafel-bowl", "tofu-burrito-bowl", "quinoa-black-bean-bowl", "mediterranean-hummus-bowl", "tofu-poke-bowl"],
  "salad-bowl": ["greek-lentil-salad", "white-bean-kale-salad", "lentil-walnut-arugula-salad", "three-bean-salad", "edamame-quinoa-salad"],
  soup: ["chickpea-spinach-soup", "fasolada", "red-lentil-tomato-soup", "pumpkin-lentil-soup", "white-bean-kale-soup", "moong-spinach-soup"],
};

export function withDishStyles(data: DataSet, styled: Record<DishStyle, readonly string[]> = STYLED): DataSet {
  const recipes = new Map([...data.recipes].map(([slug, { dish_style: _own, ...recipe }]) => [slug, recipe as typeof recipe & { dish_style?: DishStyle }]));
  for (const [style, slugs] of Object.entries(styled) as [DishStyle, string[]][]) {
    for (const slug of slugs) {
      const recipe = recipes.get(slug);
      if (!recipe) throw new Error(`Fixture recipe "${slug}" is not in the library.`);
      recipes.set(slug, { ...recipe, dish_style: style });
    }
  }
  return { ...data, recipes };
}
