import { DISH_STYLE_LABEL, PROTEIN_RICH_DINNER_G } from "../planner/dinner-style";
import { DISH_STYLES, type Course, type Cuisine, type DishStyle } from "../schemas";
import { defineFilters } from "./index";

/** Keyed by the schema's own lists, so a new course or cuisine does not compile until it has a label here. */
export const COURSE_LABELS: Record<Course, string> = {
  main: "Main", side: "Side", bread: "Bread", accompaniment: "Accompaniment", snack: "Snack", drink: "Drink",
};
export const CUISINE_LABELS: Record<Cuisine, string> = {
  indian: "Indian", "indian-fusion": "Indian fusion", mediterranean: "Mediterranean", "middle-eastern": "Middle Eastern",
  mexican: "Mexican", "asian-fusion": "Asian fusion", global: "Global",
};
export const DIET_LABELS = { "no-onion-garlic": "No onion or garlic", "dairy-free": "Dairy-free", vegan: "Vegan" } as const;
export type DietClaim = keyof typeof DIET_LABELS;

export interface RecipeCardData {
  slug: string;
  name: string;
  /** "component" is a part of a meal (hummus, a dressing). Hidden unless "Show parts" is on. */
  kind: "recipe" | "component";
  family: string;
  cuisine: Cuisine;
  /** A one-dish dinner style, if the recipe is one. */
  dishStyle?: DishStyle;
  /** Meals only; a part of a meal has no course. */
  course: Course | null;
  /** Computed from the ingredients (`lib/nutrition/diet.ts`), never typed. */
  diet: DietClaim[];
  slots: string[];
  proteinG: number;
  kcal: number;
  activeMin: number;
  tags: string[];
  lowSugar: boolean;
  light: boolean;
  dense: boolean;
  image: string | null;
  thumbs: string[];
  favourite: boolean;
  tested: boolean;
  rating: number | null;
  banned: boolean;
  /** Extra search text: ingredient names and the recipe's own tags. Not shown. */
  keywords?: string[];
}

const density = (r: RecipeCardData) => (r.kcal > 0 ? r.proteinG / r.kcal : 0);

export const recipeFilters = defineFilters<RecipeCardData>({
  search: (r) => [r.name, CUISINE_LABELS[r.cuisine], r.family, r.course ?? "", ...r.slots, ...r.tags, ...(r.keywords ?? [])],
  defaultSort: "protein",
  sorts: [
    { value: "protein", label: "Most protein", compare: (a, b) => b.proteinG - a.proteinG || a.name.localeCompare(b.name) },
    { value: "density", label: "Protein per 100 kcal", compare: (a, b) => density(b) - density(a) || a.name.localeCompare(b.name) },
    { value: "fastest", label: "Fastest", compare: (a, b) => a.activeMin - b.activeMin || b.proteinG - a.proteinG },
    { value: "name", label: "Name", compare: (a, b) => a.name.localeCompare(b.name) },
  ],
  visible: (r, st) => (!r.banned || st.sel.show?.includes("hidden") === true) && (r.kind === "recipe" || st.sel.show?.includes("parts") === true),
  facets: [
    {
      key: "meal",
      label: "Meal",
      mode: "multi",
      combine: "or",
      options: ["breakfast", "lunch", "dinner", "snack", "shake"].map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1), test: (r: RecipeCardData) => r.slots.includes(v) })),
    },
    {
      key: "course",
      label: "Course",
      mode: "multi",
      combine: "or",
      options: Object.entries(COURSE_LABELS).map(([value, label]) => ({ value, label, test: (r: RecipeCardData) => r.course === value })),
    },
    {
      key: "cuisine",
      label: "Cuisine",
      mode: "multi",
      combine: "or",
      options: Object.entries(CUISINE_LABELS).map(([value, label]) => ({ value, label, test: (r: RecipeCardData) => r.cuisine === value })),
    },
    {
      key: "style",
      label: "Dinner style",
      mode: "multi",
      combine: "or",
      options: DISH_STYLES.map((value) => ({ value, label: DISH_STYLE_LABEL[value], test: (r: RecipeCardData) => r.dishStyle === value })),
    },
    {
      key: "diet",
      label: "Diet",
      mode: "multi",
      combine: "and",
      options: Object.entries(DIET_LABELS).map(([value, label]) => ({ value, label, test: (r: RecipeCardData) => r.diet.includes(value as DietClaim) })),
    },
    {
      key: "time",
      label: "Active time",
      mode: "single",
      options: [15, 20, 30].map((m) => ({ value: String(m), label: `${m} min or less`, test: (r: RecipeCardData) => r.activeMin <= m })),
    },
    {
      key: "protein",
      label: "Protein per serving",
      mode: "single",
      options: [20, PROTEIN_RICH_DINNER_G, 30].map((g) => ({ value: String(g), label: g === PROTEIN_RICH_DINNER_G ? `Protein-rich, ${g} g or more` : `${g} g or more`, test: (r: RecipeCardData) => r.proteinG >= g })),
    },
    {
      key: "health",
      label: "Health",
      mode: "multi",
      combine: "and",
      options: [
        { value: "high-protein", label: "High protein", test: (r) => r.tags.includes("high-protein") },
        { value: "nutrient-dense", label: "Nutrient-dense", test: (r) => r.dense },
        { value: "light", label: "Light", test: (r) => r.light },
        { value: "low-sugar", label: "Low sugar", test: (r) => r.lowSugar },
        { value: "high-fibre", label: "High fibre", test: (r) => r.tags.includes("high-fibre") },
      ],
    },
    {
      key: "yours",
      label: "Yours",
      mode: "multi",
      combine: "and",
      options: [
        { value: "favourites", label: "Favourites", test: (r) => r.favourite },
        { value: "tested", label: "Tested", test: (r) => r.tested },
      ],
    },
    {
      key: "show",
      label: "Also show",
      mode: "multi",
      inclusive: true,
      options: [
        { value: "parts", label: "Parts of meals", test: (r) => r.kind === "component" },
        { value: "hidden", label: "Hidden recipes", test: (r) => r.banned },
      ],
    },
  ],
  presets: [
    { id: "weeknight-high-protein", label: "Weeknight high-protein", sel: { time: ["20"], health: ["high-protein"] } },
    { id: "breakfast-20g", label: "Breakfast 20 g+", sel: { meal: ["breakfast"], protein: ["20"] } },
    { id: "tested", label: "Tested", sel: { yours: ["tested"] } },
  ],
});

/** The list a visitor without an account sees: no "Yours" facet, "Hidden recipes" option or "Tested" preset, because there is no feedback. */
export const anonymousRecipeFilters = defineFilters<RecipeCardData>({
  ...recipeFilters,
  facets: recipeFilters.facets
    .filter((f) => f.key !== "yours")
    .map((f) => (f.key === "show" ? { ...f, options: f.options.filter((o) => o.value === "parts") } : f)),
  presets: recipeFilters.presets.filter((p) => p.id !== "tested"),
});
