import { DISH_STYLES, type DishStyle } from "../schemas";
import type { Slot } from "./types";

/**
 * What a plan can ask of dinner: a one-dish style (grain bowl, salad bowl, soup) and a protein-rich main. It applies to
 * dinner only. No style and no protein switch means any dinner.
 */
export interface DinnerChoice {
  styles: readonly DishStyle[];
  proteinRich: boolean;
}

/** A protein-rich dinner has at least this much protein in one serving of the dish. */
export const PROTEIN_RICH_DINNER_G = 25;

export const DISH_STYLE_LABEL: Record<DishStyle, string> = { "grain-bowl": "Grain bowls", "salad-bowl": "Salad bowls", soup: "Soups" };
const ONE: Record<DishStyle, string> = { "grain-bowl": "grain bowl", "salad-bowl": "salad bowl", soup: "soup" };

/** Known styles only, without repeats, in the order they are offered. */
export function dishStyles(values: readonly unknown[]): DishStyle[] {
  return DISH_STYLES.filter((s) => values.includes(s));
}

/** The choice of a setup, from stored or submitted values. Both are absent on setups made before there was a choice. */
export function dinnerChoice(styles: readonly string[] | null | undefined, proteinRich: boolean | null | undefined): DinnerChoice {
  return { styles: dishStyles(styles ?? []), proteinRich: proteinRich ?? false };
}

export const hasDinnerChoice = (choice: DinnerChoice | undefined): choice is DinnerChoice => !!choice && (choice.styles.length > 0 || choice.proteinRich);

type Dish = { dishStyle?: DishStyle; perServing: { protein_g: number } };

export function fitsDinner(dish: Dish, choice: DinnerChoice | undefined): boolean {
  if (!hasDinnerChoice(choice)) return true;
  if (choice.styles.length > 0 && !(dish.dishStyle && choice.styles.includes(dish.dishStyle))) return false;
  return !choice.proteinRich || dish.perServing.protein_g >= PROTEIN_RICH_DINNER_G;
}

/**
 * A dinner of a style the plan asked for is the whole dinner: the planner adds no rice, bread or side to it. This holds
 * whatever its protein, since the style is what makes it one dish.
 */
export function isCompleteDinner(dish: Pick<Dish, "dishStyle">, slot: Slot, choice: DinnerChoice | undefined): boolean {
  return slot === "dinner" && !!dish.dishStyle && !!choice?.styles.includes(dish.dishStyle);
}

/** "a grain bowl or soup", "a soup with at least 25 g protein", "protein-rich (25 g or more a serving)". */
export function dinnerPhrase(choice: DinnerChoice): string {
  if (!choice.styles.length) return choice.proteinRich ? `protein-rich (${PROTEIN_RICH_DINNER_G} g or more a serving)` : "";
  const names = choice.styles.map((s) => ONE[s]);
  const list = names.length < 2 ? names[0]! : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
  return `a ${list}${choice.proteinRich ? ` with at least ${PROTEIN_RICH_DINNER_G} g protein` : ""}`;
}

/** One line for the setup summary. */
export function dinnerSummary(choice: DinnerChoice): string {
  const styles = choice.styles.map((s) => DISH_STYLE_LABEL[s]).join(", ");
  if (styles) return choice.proteinRich ? `${styles}. Protein-rich` : styles;
  return choice.proteinRich ? "Protein-rich" : "Any dinner";
}
