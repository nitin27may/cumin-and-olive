import type { Ingredient, Recipe } from "../schemas";

/**
 * Diet claims are computed from ingredients, never typed on a recipe. They are meant for hard filters, so they are
 * strict: every item counts, optional items and the store-bought stand-in of a part included.
 */
export interface DietProfile {
  noOnionGarlic: boolean;
  dairyFree: boolean;
  vegan: boolean;
}

export function dietProfile(
  slug: string,
  recipes: ReadonlyMap<string, Recipe>,
  ingredients: ReadonlyMap<string, Ingredient>,
  stack: readonly string[] = [],
): DietProfile {
  const profile: DietProfile = { noOnionGarlic: true, dairyFree: true, vegan: true };
  const recipe = recipes.get(slug);
  // Unknown references and cycles are reported by the validator; here they simply make no claim.
  if (!recipe || stack.includes(slug)) return { noOnionGarlic: false, dairyFree: false, vegan: false };

  const merge = (other: DietProfile) => {
    profile.noOnionGarlic &&= other.noOnionGarlic;
    profile.dairyFree &&= other.dairyFree;
    profile.vegan &&= other.vegan;
  };
  const ofIngredient = (id: string): DietProfile => {
    const ing = ingredients.get(id);
    if (!ing) return { noOnionGarlic: false, dairyFree: false, vegan: false };
    return { noOnionGarlic: !ing.contains_onion_garlic, dairyFree: !ing.is_dairy, vegan: !ing.is_dairy && !ing.is_animal_product };
  };

  for (const item of recipe.items) {
    if ("ingredient" in item) merge(ofIngredient(item.ingredient));
    else {
      merge(dietProfile(item.component, recipes, ingredients, [...stack, slug]));
      if (item.alt_ingredient) merge(ofIngredient(item.alt_ingredient));
    }
  }
  return profile;
}

const ONION_GARLIC_WORDS = /\b(onions?|shallots?|garlic|leeks?)\b/i;
/** Words that also have plant forms count only without a plant in front ("coconut milk", "soy yogurt", "butter beans"). */
const DAIRY_WORDS = /\b(ghee|paneer|dahi|curd|cheese|buttermilk|chaas|raita|ricotta|whey)\b|(?<!\b(?:coconut|soy|soya|plant|almond|peanut|nut|oat) )\b(yogh?urt|milk|butter|cream)\b(?! beans?\b)/i;
const ANIMAL_WORDS = /\bhoney\b/i;

/** Text that names something the ingredient list says is not there, for example "stir in ghee" on a dairy-free dish. */
export function dietTextProblems(recipe: Recipe, profile: DietProfile): string[] {
  const texts = [
    recipe.name,
    recipe.storage ?? "",
    ...recipe.advance_prep.map((p) => p.instruction),
    ...recipe.steps.flatMap((s) => [s.text, s.cue ?? "", s.tip ?? ""]),
  ];
  const checks: [boolean, RegExp, string][] = [
    [profile.noOnionGarlic, ONION_GARLIC_WORDS, "free of onion and garlic"],
    [profile.dairyFree, DAIRY_WORDS, "dairy-free"],
    [profile.vegan, ANIMAL_WORDS, "vegan"],
  ];
  return checks.flatMap(([claimed, words, label]) => {
    if (!claimed) return [];
    const hit = texts.map((t) => words.exec(t)?.[0]).find(Boolean);
    return hit ? [`ingredients are ${label} but the text mentions "${hit}"`] : [];
  });
}
