import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { courseProblems, kcalFloor } from "../lib/data/rules";
import { dietProfile, dietTextProblems } from "../lib/nutrition/diet";
import { RecipeSchema } from "../lib/schemas";
import type { Ingredient, Recipe } from "../lib/schemas";

const data = loadData(path.resolve(__dirname, ".."));

const ingredient = (slug: string, flags: Partial<Ingredient> = {}): [string, Ingredient] => [
  slug,
  { slug, name: slug, aliases: [], state: "ready", per100g: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 }, source: "CNF", source_id: "1", aisle: "pantry", pack_size_g: null, where_to_buy: [], is_pantry_staple: false, contains_onion_garlic: false, is_dairy: false, ...flags },
];
const ingredients = new Map([
  ingredient("rice"),
  ingredient("onion", { contains_onion_garlic: true }),
  ingredient("ghee", { is_dairy: true }),
  ingredient("honey", { is_animal_product: true }),
]);

const recipe = (slug: string, items: Recipe["items"], extra: Partial<Recipe> = {}): Recipe => ({
  slug, name: slug, kind: "recipe", family: "bowls", meal_slots: ["dinner"], cuisine: "global", course: "main", is_indian: false,
  servings: 1, prep_min: 1, active_min: 1, total_min: 1, equipment: [], tags: [], fridge_days: 1, status: "draft",
  items, advance_prep: [], steps: [{ text: "Assemble." }], ...extra,
});

describe("diet profile", () => {
  const recipes = new Map<string, Recipe>();
  for (const r of [
    recipe("plain", [{ ingredient: "rice", grams: 1 }]),
    recipe("sweet", [{ ingredient: "honey", grams: 1 }]),
    recipe("with-part", [{ component: "tadka", grams: 1 }]),
    recipe("with-bought", [{ component: "plain-part", grams: 1, alt_ingredient: "onion" }]),
    recipe("optional-ghee", [{ ingredient: "ghee", grams: 1, optional: true }]),
    recipe("tadka", [{ ingredient: "ghee", grams: 1 }, { ingredient: "onion", grams: 1 }], { kind: "component" }),
    recipe("plain-part", [{ ingredient: "rice", grams: 1 }], { kind: "component" }),
  ]) recipes.set(r.slug, r);
  const of = (slug: string) => dietProfile(slug, recipes, ingredients);

  it("follows ingredients through parts, bought stand-ins and optional items", () => {
    expect(of("plain")).toEqual({ noOnionGarlic: true, dairyFree: true, vegan: true });
    expect(of("sweet")).toEqual({ noOnionGarlic: true, dairyFree: true, vegan: false });
    expect(of("with-part")).toEqual({ noOnionGarlic: false, dairyFree: false, vegan: false });
    expect(of("with-bought")).toEqual({ noOnionGarlic: false, dairyFree: true, vegan: true });
    expect(of("optional-ghee").dairyFree).toBe(false);
  });

  it("makes no claim for an unknown reference", () => {
    expect(of("missing")).toEqual({ noOnionGarlic: false, dairyFree: false, vegan: false });
  });

  it("rejects text that names what the ingredients leave out, but not plant milks", () => {
    const profile = of("plain");
    const say = (text: string) => dietTextProblems(recipe("plain", [], { steps: [{ text }] }), profile);
    expect(say("Fry the garlic.")).toHaveLength(1);
    expect(say("Finish with ghee.")).toHaveLength(1);
    expect(say("Pour in the milk.")).toHaveLength(1);
    expect(say("Drizzle honey over.")).toHaveLength(1);
    expect(say("Stir in coconut milk and peanut butter until creamy.")).toEqual([]);
    expect(say("Fold the soy yogurt into the butter beans.")).toEqual([]);
  });

  it("flags the data correctly", () => {
    expect(dietProfile("chole-masala", data.recipes, data.ingredients).noOnionGarlic).toBe(false);
    expect(dietProfile("chole-masala", data.recipes, data.ingredients).vegan).toBe(true);
    expect(dietProfile("palak-paneer", data.recipes, data.ingredients).dairyFree).toBe(false);
    expect(data.ingredients.get("honey")?.is_animal_product).toBe(true);
  });
});

describe("course and cuisine", () => {
  const base = recipe("x", [{ ingredient: "rice", grams: 1 }]);

  it("requires a course on recipes only, and a listed cuisine", () => {
    expect(RecipeSchema.safeParse(base).success).toBe(true);
    expect(RecipeSchema.safeParse({ ...base, course: undefined }).success).toBe(false);
    expect(RecipeSchema.safeParse({ ...base, kind: "component" }).success).toBe(false);
    expect(RecipeSchema.safeParse({ ...base, cuisine: "greek" }).success).toBe(false);
    expect(RecipeSchema.safeParse({ ...base, region: "south-indian" }).success).toBe(false);
    expect(RecipeSchema.safeParse({ ...base, cuisine: "indian", region: "south-indian" }).success).toBe(true);
  });

  it("keeps sides and breads in the families the planner leaves out", () => {
    expect(courseProblems(base)).toEqual([]);
    expect(courseProblems({ ...base, course: "side" })).toHaveLength(1);
    expect(courseProblems({ ...base, family: "sides" })).toHaveLength(1);
    expect(courseProblems({ ...base, course: "bread" })).toHaveLength(1);
    expect(courseProblems({ ...base, family: "shakes" })).toHaveLength(1);
    expect(courseProblems({ ...base, meal_slots: ["snack"] })).toHaveLength(1);
    expect(courseProblems({ ...base, course: "snack" })).toHaveLength(1);
    for (const r of data.recipes.values()) expect(courseProblems(r)).toEqual([]);
  });

  it("lets a small accompaniment through the energy check but not a small main", () => {
    expect(kcalFloor(base)).toBe(150);
    expect(kcalFloor({ ...base, course: "accompaniment" })).toBe(15);
    expect(kcalFloor({ ...base, course: "bread" })).toBe(80);
    expect(kcalFloor({ ...base, course: "drink" })).toBe(50);
  });
});
