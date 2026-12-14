import type { DataSet } from "../data/load";
import { effectiveActiveMin, makeAheadMin } from "../data/rules";
import { dietProfile } from "../nutrition/diet";
import { anchorIngredients, perServing, proteinByIngredient } from "../nutrition/macros";
import type { RecipeTotals } from "../nutrition/macros";
import { isLight, isLowSugar, nutrientDenseSet, qualityPerServing } from "../nutrition/quality";
import type { Candidate } from "./types";

const SWEETENERS = new Set(["jaggery", "honey", "sugar", "maple-syrup", "dates", "raisins"]);
const SWEET_AISLES = new Set(["fruit", "dried-fruit"]);
/** Cooking fruit that belongs to savoury food. */
const SOUR_OR_STARCHY_FRUIT = /^(lemon|lime|tamarind|plantain|tomato|avocado|pomegranate|olive)/;

/** Carbohydrate from the grain aisle in one serving, parts included. */
function grainCarbs(slug: string, data: DataSet, scale = 1): number {
  const r = data.recipes.get(slug)!;
  let total = 0;
  for (const item of r.items) {
    if ("ingredient" in item) {
      const ing = data.ingredients.get(item.ingredient)!;
      if (ing.aisle === "grains" || item.ingredient === "rice-flour") total += item.grams * scale * (ing.per100g.carbs_g / 100);
    } else {
      const part = data.recipes.get(item.component)!;
      total += grainCarbs(item.component, data, (scale * item.grams) / part.items.reduce((sum, i) => sum + i.grams, 0));
    }
  }
  return total;
}

function isSweet(ingredients: ReadonlySet<string>, data: DataSet): boolean {
  return [...ingredients].some((slug) => {
    const aisle = data.ingredients.get(slug)?.aisle;
    return SWEETENERS.has(slug) || (aisle !== undefined && SWEET_AISLES.has(aisle) && !SOUR_OR_STARCHY_FRUIT.test(slug));
  });
}

export interface Feedback {
  favourite: boolean;
  banned: boolean;
  rating: number | null;
  tested: boolean;
}

/** All ingredient slugs a recipe uses, expanded through components. */
export function ingredientsOf(slug: string, data: DataSet): Set<string> {
  return new Set(proteinByIngredient(slug, data.recipes, data.ingredients).keys());
}

export function buildCandidates(data: DataSet, feedback: ReadonlyMap<string, Feedback> = new Map()): Candidate[] {
  const memo = new Map<string, RecipeTotals>();
  const out: Candidate[] = [];
  const quality = new Map<string, ReturnType<typeof qualityPerServing>>();
  for (const r of data.recipes.values()) {
    if (r.kind !== "recipe") continue;
    quality.set(r.slug, qualityPerServing(r.slug, perServing(r.slug, data.recipes, data.ingredients, memo), data.recipes, data.ingredients, data.micros));
  }
  const dense = nutrientDenseSet(new Map([...quality].map(([k, v]) => [k, v.score])));
  for (const r of data.recipes.values()) {
    if (r.kind !== "recipe") continue;
    const fb = feedback.get(r.slug);
    const q = quality.get(r.slug)!;
    const ingredients = ingredientsOf(r.slug, data);
    out.push({
      slug: r.slug,
      name: r.name,
      family: r.family,
      // The schema requires a course on every recipe.
      course: r.course!,
      cuisine: r.cuisine,
      ...(r.dish_style ? { dishStyle: r.dish_style } : {}),
      diet: dietProfile(r.slug, data.recipes, data.ingredients),
      grainCarbsG: grainCarbs(r.slug, data) / r.servings,
      sweet: isSweet(ingredients, data),
      hasChutney: r.items.some((item) => "component" in item && item.component.includes("chutney")),
      mealSlots: r.meal_slots,
      isIndian: r.is_indian,
      // Hands-on time on the day: parts that must be made fresh count, make-ahead parts do not.
      activeMin: effectiveActiveMin(r, data.recipes),
      makeAheadMin: makeAheadMin(r, data.recipes),
      perServing: perServing(r.slug, data.recipes, data.ingredients, memo),
      anchors: anchorIngredients(r.slug, data.recipes, data.ingredients),
      ingredients,
      lowSugar: isLowSugar(q),
      light: isLight(q, r.meal_slots[0] ?? "dinner"),
      nutrientDense: dense.has(r.slug),
      freeSugarG: q.freeSugarG,
      nutrientScore: q.score,
      batchFriendly: r.fridge_days >= 3,
      fridgeDays: r.fridge_days,
      favourite: fb?.favourite ?? false,
      banned: fb?.banned ?? false,
      rating: fb?.rating ?? null,
      tested: fb?.tested ?? false,
    });
  }
  return out;
}
