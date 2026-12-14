import type { DietProfile } from "../nutrition/diet";
import type { Course, Cuisine, DishStyle, Macros } from "../schemas";
import type { CuisineChoice } from "./cuisine";
import type { DietFlag } from "./diet";
import type { DinnerChoice } from "./dinner-style";

export type Slot = "breakfast" | "lunch" | "dinner" | "snack" | "shake";

export interface Candidate {
  slug: string;
  name: string;
  family: string;
  course: Course;
  cuisine: Cuisine;
  /** A one-dish dinner style the recipe belongs to, if any. */
  dishStyle?: DishStyle;
  /** What the ingredients allow. Hard filters for the diet switches. */
  diet: DietProfile;
  /** Carbohydrate from grain in one serving, so the planner knows whether a dish still needs rice or bread. */
  grainCarbsG: number;
  /** Sweetened or fruit-based, so no chutney goes beside it. */
  sweet: boolean;
  /** A chutney is already one of its parts. */
  hasChutney: boolean;
  mealSlots: readonly string[];
  isIndian: boolean;
  activeMin: number;
  /** Hands-on minutes that can be done days earlier (parts that keep two days or more). Shown, never used to pick recipes. */
  makeAheadMin: number;
  perServing: Macros;
  /** Ingredients supplying at least 20 percent of the protein. */
  anchors: readonly string[];
  /** Every ingredient used, expanded through components. */
  ingredients: ReadonlySet<string>;
  /** Free sugars at or under 5 percent of the serving's energy. */
  lowSugar: boolean;
  /** Under the app's calorie ceiling for its slot. */
  light: boolean;
  /** In the top third of the library by NRF-style score. */
  nutrientDense: boolean;
  freeSugarG: number;
  nutrientScore: number;
  /** Keeps three days or more in the fridge, so it suits cooking ahead. */
  batchFriendly: boolean;
  fridgeDays: number;
  favourite: boolean;
  banned: boolean;
  rating: number | null;
  tested: boolean;
}

/** variety: every meal different. leftovers: dinner is eaten again as next day's lunch. batch: each lunch repeats for 2 to 3 days. */
export type PrepStyle = "variety" | "leftovers" | "batch";

export interface HealthFocus {
  nutrientDense: boolean;
  lowSugar: boolean;
  light: boolean;
}

export interface PersonTarget {
  id: string;
  name: string;
  proteinTargetG: number;
  kcalTarget: number | null;
  /** Energy need estimated from the profile. Used for the daily floor when no calorie target is chosen. */
  estimatedKcal?: number | null;
  /** Diet switches. Any person's switch applies to the whole plan. */
  diet?: ReadonlySet<DietFlag>;
  liked: ReadonlySet<string>;
  avoided: ReadonlySet<string>;
}

export interface LockedSlot {
  date: string;
  slot: Slot;
  recipeSlug: string;
  /** Stored portions and companions of the locked meal, which a new generation leaves as they are. */
  servings?: Record<string, number>;
  sides?: readonly PlannedSide[];
}

/** A side, bread or accompaniment served with a meal. */
export interface PlannedSide {
  recipeSlug: string;
  /** Portion per person id, in quarter servings. A person without one does not get this dish. */
  servings: Record<string, number>;
}

export interface PlanInput {
  /** ISO dates, inclusive, in order. */
  dates: readonly string[];
  mealTypes: readonly Slot[];
  people: readonly PersonTarget[];
  prepStyle?: PrepStyle;
  /** Gentle nudges toward nutrient-dense, low-sugar and lighter meals. Omitted means no nudge. */
  healthFocus?: HealthFocus;
  /** The cuisines asked for. Empty or omitted means all. */
  cuisines?: readonly CuisineChoice[];
  /** What dinner should be. Omitted means any dinner. */
  dinner?: DinnerChoice;
  /** Applies to every day when set. Otherwise weekdays use 20. */
  maxActiveMin: number | null;
  /** Hands-on minutes on Monday to Friday. Wins over `maxActiveMin`. */
  weekdayMaxActiveMin?: number | null;
  /** Hands-on minutes on Saturday and Sunday. Wins over `maxActiveMin`. */
  weekendMaxActiveMin?: number | null;
  pinnedRecipes: readonly string[];
  locked: readonly LockedSlot[];
  /** Meals nobody is cooking (skipped or eating out). They are left empty. */
  skipped?: readonly { date: string; slot: Slot }[];
  /** Plan one breakfast and repeat it, where it fits the day's time limit. */
  sameBreakfast?: boolean;
  seed: number;
}

export interface PlannedSlot {
  date: string;
  slot: Slot;
  recipeSlug: string;
  /** Portion per person id, in quarter servings. */
  servings: Record<string, number>;
  /** Sides, breads and accompaniments served with it. */
  sides?: PlannedSide[];
  locked: boolean;
  /** Eaten again from an earlier cook, not cooked fresh. */
  isLeftover?: boolean;
  /** Why this was chosen, shown in the swap sheet. */
  reasons: string[];
}

export interface DayPersonSummary {
  date: string;
  personId: string;
  proteinG: number;
  kcal: number;
  proteinTargetG: number;
  /** met: at or above target; near: within 15 percent; short: below that. */
  status: "met" | "near" | "short";
  /** The share of the person's daily energy that the planned meals stand for, and the least they should reach. */
  energyTargetKcal: number;
  energyFloorKcal: number;
  energyStatus: "met" | "under";
}

export type PlanWarning =
  | { type: "protein_gap"; date: string; personId: string; gapG: number; suggestion: "add_shake" | "choose_proteins" }
  | { type: "energy_gap"; date: string; personId: string; gapKcal: number }
  | { type: "off_diet"; date: string; slot: Slot; recipeSlug: string }
  | { type: "few_options"; date: string; slot: Slot; options: number }
  | { type: "liked_unused"; personId: string; ingredient: string }
  | { type: "pinned_unplaced"; recipeSlug: string }
  /** Meals, shakes aside, from outside the chosen cuisines, out of `of`. */
  | { type: "other_cuisine"; cuisines: readonly CuisineChoice[]; meals: number; of: number }
  /** Dinners that are not what was asked of dinner, out of `of` dinners. */
  | { type: "other_dinner"; choice: DinnerChoice; meals: number; of: number };

export interface GeneratedPlan {
  slots: PlannedSlot[];
  days: DayPersonSummary[];
  warnings: PlanWarning[];
}
