import type { DietProfile } from "../nutrition/diet";

/** The switches a person can turn on, as stored in `people.diet_flags`. */
export const DIET_FLAGS = ["no_onion_garlic", "vegan", "dairy_free"] as const;
export type DietFlag = (typeof DIET_FLAGS)[number];

const PROFILE_KEY: Record<DietFlag, keyof DietProfile> = { no_onion_garlic: "noOnionGarlic", vegan: "vegan", dairy_free: "dairyFree" };

/** Stored flags the planner knows. Anything else (older imports) is ignored. */
export function dietFlagsOf(values: readonly string[] | null | undefined): Set<DietFlag> {
  return new Set(DIET_FLAGS.filter((flag) => values?.includes(flag)));
}

/** A plan has one dish per meal for everyone, so one person's switch applies to the whole plan. */
export function planDiet(people: readonly { diet?: ReadonlySet<DietFlag> }[]): Set<DietFlag> {
  return new Set(DIET_FLAGS.filter((flag) => people.some((p) => p.diet?.has(flag))));
}

/** Hard filter: a recipe passes only when its ingredients satisfy every switch that is on. */
export function dietAllows(recipe: { diet: DietProfile }, people: readonly { diet?: ReadonlySet<DietFlag> }[]): boolean {
  return [...planDiet(people)].every((flag) => recipe.diet[PROFILE_KEY[flag]]);
}
