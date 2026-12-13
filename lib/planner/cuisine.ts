import type { Cuisine } from "../schemas";
import type { Slot } from "./types";

/**
 * The cuisines a person can ask a plan for. Each choice stands for one or two of the library's cuisine values. No choice
 * means all of them.
 */
export const CUISINE_CHOICES = ["indian", "mediterranean", "mexican", "asian", "global"] as const;
export type CuisineChoice = (typeof CUISINE_CHOICES)[number];

const INCLUDES: Record<CuisineChoice, readonly Cuisine[]> = {
  indian: ["indian", "indian-fusion"],
  mediterranean: ["mediterranean", "middle-eastern"],
  mexican: ["mexican"],
  asian: ["asian-fusion"],
  global: ["global"],
};

export const CUISINE_CHOICE_LABEL: Record<CuisineChoice, string> = {
  indian: "Indian",
  mediterranean: "Mediterranean",
  mexican: "Mexican",
  asian: "Asian fusion",
  global: "Global",
};

/** A shake is a drink made to reach a protein target, so no cuisine choice applies to it. */
export const cuisineApplies = (slot: Slot): boolean => slot !== "shake";

/** Known choices only, without repeats, in the order they are offered. */
export function cuisineChoices(values: readonly unknown[]): CuisineChoice[] {
  return CUISINE_CHOICES.filter((c) => values.includes(c));
}

/**
 * What the old Indian/global slider meant, in choices. Only its far ends said "this and not that"; anything between was a
 * mix, which is every cuisine.
 */
export function cuisinesFromBalance(balance: number): CuisineChoice[] {
  if (balance >= 0.8) return ["indian"];
  if (balance <= 0.2) return CUISINE_CHOICES.filter((c) => c !== "indian");
  return [];
}

/** The choices of a setup: the stored ones, or for one made before there were any, what its slider value meant. */
export function setupCuisines(cuisines: readonly string[] | null | undefined, balance: number | null | undefined): CuisineChoice[] {
  if (cuisines) return cuisineChoices(cuisines);
  return typeof balance === "number" ? cuisinesFromBalance(balance) : [];
}

/** `plan_setups.cuisine_balance` cannot be empty, and the previous release still reads it. */
export function balanceForCuisines(choices: readonly CuisineChoice[]): number {
  if (choices.length === 0) return 0.6;
  if (!choices.includes("indian")) return 0;
  return choices.length === 1 ? 1 : 0.6;
}

export function choiceOf(cuisine: Cuisine): CuisineChoice {
  return CUISINE_CHOICES.find((c) => INCLUDES[c].includes(cuisine))!;
}

export function fitsCuisines(recipe: { cuisine: Cuisine }, choices: readonly CuisineChoice[]): boolean {
  return choices.length === 0 || choices.includes(choiceOf(recipe.cuisine));
}

/** "Indian", "Indian or Mexican", "Indian, Mediterranean or Mexican". Empty for no choice. */
export function cuisineNames(choices: readonly CuisineChoice[]): string {
  const names = choices.map((c) => CUISINE_CHOICE_LABEL[c]);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}
