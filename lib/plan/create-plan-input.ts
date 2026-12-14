import { z } from "zod";
import { CUISINE_CHOICES } from "../planner/cuisine";
import { DIET_FLAGS } from "../planner/diet";
import { DISH_STYLES, MEAL_SLOTS } from "../schemas";

/** Shared by the create-plan action, the anonymous draft and the draft import. Pure: safe in the browser. */
export const CreatePlanInput = z.object({
  personIds: z.array(z.number().int().positive()).min(1, "Choose at least one person"),
  startDate: z.string(),
  endDate: z.string(),
  mealTypes: z.array(z.enum(MEAL_SLOTS)).min(1, "Choose at least one meal type"),
  /** The cuisines asked for; empty means all. */
  cuisines: z.array(z.enum(CUISINE_CHOICES)).max(CUISINE_CHOICES.length).optional(),
  /** The old Indian/global slider. Read only when `cuisines` is absent: drafts and pages from before the choices. */
  cuisineBalance: z.number().min(0).max(1).optional(),
  /** Dinner only: the one-dish styles asked for (empty means any dinner) and whether the dish should be protein-rich. */
  dinnerStyles: z.array(z.enum(DISH_STYLES)).max(DISH_STYLES.length).optional(),
  proteinRichDinners: z.boolean().optional(),
  maxActiveMin: z.number().int().positive().nullable(),
  /** Separate hands-on limits for Monday to Friday and the weekend. Omitted or null uses `maxActiveMin`. */
  weekdayMaxActiveMin: z.number().int().positive().nullable().optional(),
  weekendMaxActiveMin: z.number().int().positive().nullable().optional(),
  pinned: z.array(z.string()),
  healthFocus: z.object({ nutrientDense: z.boolean(), lowSugar: z.boolean(), light: z.boolean() }).default({ nutrientDense: true, lowSugar: true, light: true }),
  prepStyle: z.enum(["variety", "leftovers", "batch"]).default("leftovers"),
  sameBreakfast: z.boolean().optional(),
  /** The diet switches the plan should follow, for everyone eating. Omitted leaves each profile's own switches. */
  diet: z.array(z.enum(DIET_FLAGS)).max(DIET_FLAGS.length).optional(),
  prefs: z.record(z.string(), z.object({ liked: z.array(z.string()), avoided: z.array(z.string()) })),
  /** ISO weekdays (1 = Monday ... 7 = Sunday): when to finish shopping and when to batch cook. Optional. */
  shoppingDay: z.number().int().min(1, "Choose a day from Monday to Sunday").max(7, "Choose a day from Monday to Sunday").nullable().optional(),
  prepDay: z.number().int().min(1, "Choose a day from Monday to Sunday").max(7, "Choose a day from Monday to Sunday").nullable().optional(),
});

export type CreatePlanInputData = z.output<typeof CreatePlanInput>;
