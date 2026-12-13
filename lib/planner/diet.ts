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

/** The wording of each switch, shared by the profile form and plan setup. */
export const DIET_LABEL: Record<DietFlag, { title: string; hint: string }> = {
  no_onion_garlic: { title: "No onion or garlic", hint: "Leaves out recipes that use either." },
  vegan: { title: "Vegan", hint: "Leaves out dairy, honey and other animal foods." },
  dairy_free: { title: "Dairy-free", hint: "Leaves out milk, paneer, yogurt, ghee and butter." },
};

/**
 * One person's switches after the household's effective set is changed from `before` to `after`. Only the switches that
 * were turned on or off move, so one person's own choices are not copied onto everyone who eats with them.
 */
export function applyDietChange(own: readonly string[], before: ReadonlySet<DietFlag>, after: ReadonlySet<DietFlag>): DietFlag[] {
  const mine = dietFlagsOf(own);
  return DIET_FLAGS.filter((flag) => (after.has(flag) ? mine.has(flag) || !before.has(flag) : mine.has(flag) && !before.has(flag)));
}
