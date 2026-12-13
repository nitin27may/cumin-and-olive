import { aisleLabel, SLOT_LABEL } from "../format";
import type { PartModes } from "../parts/mode";
import { resolverFor } from "../parts/resolve";
import { datesBetween } from "../planner/dates";
import { quarterLabel } from "../nutrition/portion";
import { buildNight, type RoutineInput } from "../prep/night";
import type { CookEvent, MealRef } from "../prep/session";
import { storageAdvice } from "../recipes/storage";
import type { IsoWeekday } from "../routines/types";
import { displayName, type Ingredient, type Recipe } from "../schemas";
import { measure, purchase, weightText } from "./kitchen-units";
import { neededWeights, soakGrams } from "./prep-weights";
import { NUTRIENT_KEYS, type DayRow, type ExportWeek, type MealRow, type Nutrients, type PlanExport } from "./model";
import { buildScheduleModel, cellNames, shortDate, type ScheduleModel } from "./schedule-model";

/**
 * What the week pack shows, as plain data: the week grid, a shopping list per week, the prep plan by day, a card for
 * everything cooked, and the nutrition appendix. The PDF builder only lays this out.
 */

export const SECTIONS = ["week", "shopping", "prep", "recipes", "nutrition"] as const;
export type Section = (typeof SECTIONS)[number];

/** `?sections=week,shopping`. Missing is everything; an unknown name or an empty list is undefined. */
export function parseSections(value: string | null): Section[] | undefined {
  if (value === null) return [...SECTIONS];
  const names = value.split(",").filter(Boolean);
  if (names.length === 0 || names.some((n) => !(SECTIONS as readonly string[]).includes(n))) return undefined;
  return SECTIONS.filter((s) => names.includes(s));
}

export interface WeekPackData {
  planId: number;
  plan: PlanExport;
  /** One entry per planned meal, servings summed over everyone eating it. */
  meals: readonly MealRef[];
  /** Batch cooking weekday, already filtered with `effectivePrepDay`. */
  prepDay: IsoWeekday | null;
  partModes: PartModes;
  routines: readonly RoutineInput[];
  /** Items the household typed into the grocery list. */
  manual: readonly { text: string; checked: boolean }[];
  /** Ingredient slugs already ticked off the grocery list. */
  ticked: ReadonlySet<string>;
}

export interface Library {
  recipes: ReadonlyMap<string, Recipe>;
  ingredients: ReadonlyMap<string, Ingredient>;
}

export interface PackOptions {
  /** 1-based week. Omit for every week. */
  week?: number | null;
  /** Leave out what is already ticked. */
  toBuyOnly?: boolean;
}

export interface ShoppingItem {
  name: string;
  amount: string;
  detail: string;
  done: boolean;
}

export interface ShoppingWeek {
  title: string;
  aisles: { aisle: string; items: ShoppingItem[] }[];
  /** Cupboard staples: check them rather than buy by weight. */
  pantry: { name: string; need: string; done: boolean }[];
  /** The household's own items. Listed once, with the first week. */
  extra: { text: string; done: boolean }[];
}

export interface CookLine {
  name: string;
  cardId: string;
  amount: string;
  eatenAt: string;
  activeMin: number;
  totalMin: number;
  /** "Keeps to Thu 17 Dec" for food cooked ahead, otherwise empty. */
  keeps: string;
}

export interface PrepDayPlan {
  date: string;
  label: string;
  cook: CookLine[];
  fromFridge: string[];
  tonight: { forName: string; text: string }[];
}

export interface CardIngredient {
  name: string;
  /** One per card column. Empty strings for a part you already have. */
  amounts: string[];
}

export interface RecipeCard {
  id: string;
  name: string;
  kind: Recipe["kind"];
  /** When it is eaten, or what it goes into. */
  usedFor: string;
  /** What goes on each plate. Empty for parts and routines. */
  serve: string;
  time: string;
  columns: { title: string; sub: string }[];
  ingredients: CardIngredient[];
  ahead: string[];
  /** Set when the steps quote amounts but the table is scaled, so the two do not match. */
  stepsNote: string;
  steps: { text: string; cue: string | null; tip: string | null; minutes: number | null }[];
  storage: string;
}

export interface NutritionRow {
  slot: string;
  recipe: string;
  who: string;
  portion: string;
  values: Nutrients;
}

export interface NutritionDay {
  label: string;
  meals: NutritionRow[];
  totals: { who: string; proteinPct: number; proteinTargetG: number; values: Nutrients }[];
}

export interface WeekPack {
  title: string;
  generatedOn: string;
  schedule: ScheduleModel;
  shopping: ShoppingWeek[];
  prep: PrepDayPlan[];
  cards: RecipeCard[];
  nutrition: { people: PlanExport["people"]; averages: DayRow[]; days: NutritionDay[]; notes: string[] };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const day = (iso: string) => `${WEEKDAYS[dow(iso)]} ${shortDate(iso)}`;
const longDay = (iso: string) => `${LONG_WEEKDAYS[dow(iso)]} ${shortDate(iso)}`;
const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack", "shake"];
const bySlot = (a: { date: string; slot: string }, b: { date: string; slot: string }) => a.date.localeCompare(b.date) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot);
const unique = <T>(list: T[]) => [...new Set(list)];
const slotLabel = (slot: string) => SLOT_LABEL[slot] ?? slot;
const mealName = (m: { date: string; slot: string }) => `${WEEKDAYS[dow(m.date)]} ${slotLabel(m.slot).toLowerCase()}`;
const servingsText = (n: number) => `${quarterLabel(n)} ${n === 1 ? "serving" : "servings"}`;
/** "3 min", "1 h", "4 h 10 min". */
export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`);
const cardId = (kind: string, slug: string) => `card-${kind}-${slug}`;
const weekTitle = (w: { from: string; to: string }) => (w.from === w.to ? longDay(w.from) : `${day(w.from)} to ${day(w.to)}`);

function shoppingWeeks(data: WeekPackData, weeks: readonly ExportWeek[], options: PackOptions): ShoppingWeek[] {
  return weeks.map((w, i) => {
    const rows = data.plan.grocery
      // Fresh produce is flagged as a staple for some items (lemons, ginger, chillies) but still has to be bought.
      .map((g) => ({ g, need: g.weekG[w.n - 1] ?? 0, done: data.ticked.has(g.slug), check: g.pantry && g.aisle !== aisleLabel("vegetables") }))
      .filter((r) => r.need > 0 && !(options.toBuyOnly && r.done));
    const buy = rows.filter((r) => !r.check);
    return {
      title: weekTitle(w),
      aisles: unique(buy.map((r) => r.g.aisle)).map((aisle) => ({
        aisle,
        items: buy.filter((r) => r.g.aisle === aisle).map((r) => ({ name: r.g.item, done: r.done, ...purchase(r.g.slug, r.need, r.g.packSizeG) })),
      })),
      pantry: rows.filter((r) => r.check).map((r) => ({ name: r.g.item, need: r.need >= 100 ? weightText(Math.ceil(r.need / 10) * 10) : "", done: r.done })),
      extra: i === 0 ? data.manual.filter((m) => !(options.toBuyOnly && m.checked)).map((m) => ({ text: m.text, done: m.checked })) : [],
    };
  });
}

function cookLine(e: CookEvent): CookLine {
  const covers = [...e.covers].sort(bySlot);
  return {
    name: e.name,
    cardId: cardId(e.kind, e.slug),
    amount: e.kind === "component" ? `about ${weightText(Math.round((e.neededG ?? 0) / 5) * 5)}` : servingsText(e.servings),
    eatenAt: unique(covers.map(mealName)).join(", "),
    activeMin: e.activeMin,
    totalMin: e.totalMin,
    keeps: e.fresh ? "" : `Keeps to ${day(e.useBy)}`,
  };
}

function prepDays(data: WeekPackData, lib: Library, night: ReturnType<typeof buildNight>, meals: readonly MealRef[], carried: ReadonlyMap<string, string>): PrepDayPlan[] {
  const { guide, tasks } = night;
  const dates = unique([...guide.events.map((e) => e.cookDate), ...tasks.map((t) => t.dueDate), ...meals.map((m) => m.date)]).sort();
  return dates
    .map((date): PrepDayPlan => {
      // Parts first, because the meals that use them are cooked after.
      const cooked = guide.events
        .filter((e) => e.cookDate === date)
        .sort((a, b) => Number(a.kind === "recipe") - Number(b.kind === "recipe") || bySlot([...a.covers].sort(bySlot)[0]!, [...b.covers].sort(bySlot)[0]!));
      const fromFridge = [...meals]
        .filter((m) => m.date === date)
        .sort(bySlot)
        .flatMap((m) => {
          const name = `${slotLabel(m.slot)}: ${lib.recipes.get(m.recipeSlug)?.name ?? m.recipeSlug}`;
          const earlier = carried.get(mealKey(m));
          if (earlier) return [`${name} (cooked ${day(earlier)}, the week before)`];
          const line = guide.eat.find((x) => x.date === m.date && x.slot === m.slot && x.recipeSlug === m.recipeSlug);
          if (!line || line.cookDate === date) return [];
          return [`${name} (cooked ${day(line.cookDate)})`];
        });
      return { date, label: longDay(date), cook: cooked.map(cookLine), fromFridge, tonight: tasks.filter((t) => t.dueDate === date).map((t) => ({ forName: t.forName, text: t.text })) };
    })
    .filter((d) => d.cook.length || d.fromFridge.length || d.tonight.length);
}

const mealKey = (m: { date: string; slot: string; recipeSlug: string }) => `${m.date}|${m.slot}|${m.recipeSlug}`;

/** One ingredient list, with an amount for each different batch size. */
function ingredientRows(recipe: Recipe, factors: readonly number[], lib: Library, partModes: PartModes): CardIngredient[] {
  const resolve = resolverFor(partModes);
  return recipe.items.map((item) => {
    const optional = item.optional ? " (optional)" : "";
    if ("ingredient" in item) {
      const ing = lib.ingredients.get(item.ingredient);
      return { name: `${ing ? displayName(ing) : item.ingredient}${optional}`, amounts: factors.map((f) => measure(item.ingredient, item.grams * f)) };
    }
    const part = lib.recipes.get(item.component)?.name ?? item.component;
    const mode = resolve?.(item.component);
    if (mode === "have") return { name: `${part} (you have it)${optional}`, amounts: factors.map((f) => measure(item.component, item.grams * f)) };
    const alt = mode === "buy" && item.alt_ingredient ? lib.ingredients.get(item.alt_ingredient) : undefined;
    const name = alt ? `${displayName(alt)} (bought, in place of ${part})` : `${part} (see its card)`;
    const count = (f: number) => (item.display_qty && item.display_unit && !alt ? `${quarterLabel(item.display_qty * f)} ${item.display_unit} (${weightText(Math.round(item.grams * f))})` : measure(item.component, item.grams * f));
    return { name: `${name}${optional}`, amounts: factors.map(count) };
  });
}

interface Batch {
  factor: number;
  label: string;
  when: string;
}

/** Cooks of the same size share a column. */
function columnsOf(batches: Batch[]): { factors: number[]; columns: RecipeCard["columns"] } {
  const groups = new Map<string, Batch[]>();
  for (const b of batches) groups.set(b.factor.toFixed(3), [...(groups.get(b.factor.toFixed(3)) ?? []), b]);
  const list = [...groups.values()];
  return {
    factors: list.map((g) => g[0]!.factor),
    columns: list.map((g) => ({ title: g[0]!.label, sub: g.map((b) => b.when).filter(Boolean).join(", ") })),
  };
}

const STEP_AMOUNT = /\d\s?(g|kg|ml|l|litres?|tbsp|tsp|cups?)\b/i;

function cardBody(recipe: Recipe, batches: Batch[], lib: Library, partModes: PartModes) {
  const { factors, columns } = columnsOf(batches);
  return {
    id: cardId(recipe.kind, recipe.slug),
    name: recipe.name,
    kind: recipe.kind,
    time: `${duration(recipe.active_min)} hands-on, ${duration(recipe.total_min)} in all`,
    columns,
    ingredients: ingredientRows(recipe, factors, lib, partModes),
    ahead: recipe.advance_prep.map((a) => {
      // The same rounding as the prep tasks, so the card and the prep plan state one weight.
      const scaled = (g: number) => (recipe.kind === "component" ? soakGrams(g) : Math.round(g));
      const grams = a.grams && factors.length === 1 ? ` (${weightText(scaled(a.grams * factors[0]!))})` : "";
      return `${a.instruction}${grams}, ${a.lead_hours} h ahead`;
    }),
    stepsNote: factors.some((f) => Math.abs(f - 1) > 0.01) && recipe.steps.some((s) => STEP_AMOUNT.test(s.text))
      ? "Amounts written in the steps are for the recipe as first written. Cook with the amounts in the table."
      : "",
    steps: recipe.steps.map((s) => ({ text: s.text, cue: s.cue ?? null, tip: s.tip ?? null, minutes: s.timer_sec ? Math.round(s.timer_sec / 60) || 1 : null })),
    storage: recipe.kind === "routine" ? "" : storageAdvice(recipe),
  };
}

function portions(rows: MealRow[], data: WeekPackData): string {
  return data.plan.people
    .flatMap((p) => {
      const mine = rows.filter((r) => r.personId === p.id);
      if (!mine.length) return [];
      const distinct = unique(mine.map((r) => r.portion));
      const text = distinct.length === 1 ? distinct[0]! : distinct.map((d) => `${d} (${unique(mine.filter((r) => r.portion === d).map((r) => WEEKDAYS[dow(r.date)])).join(", ")})`).join(", ");
      return [`${p.name}: ${text}`];
    })
    .join("; ");
}

function recipeCards(data: WeekPackData, lib: Library, night: ReturnType<typeof buildNight>, meals: readonly MealRef[]): RecipeCard[] {
  const byItem = new Map<string, CookEvent[]>();
  const events = [...night.guide.events].sort((a, b) => a.cookDate.localeCompare(b.cookDate) || Number(a.kind === "recipe") - Number(b.kind === "recipe") || a.name.localeCompare(b.name));
  for (const e of events) byItem.set(`${e.kind}:${e.slug}`, [...(byItem.get(`${e.kind}:${e.slug}`) ?? []), e]);

  const cards = [...byItem.values()].flatMap((list): RecipeCard[] => {
    const first = list[0]!;
    const recipe = lib.recipes.get(first.slug);
    if (!recipe) return [];
    const component = first.kind === "component";
    const batches = list.map((e): Batch => {
      if (component) {
        const grams = e.neededG ?? 0;
        return { factor: grams / (e.yieldG || 1), label: `about ${weightText(Math.round(grams / 5) * 5)}`, when: day(e.cookDate) };
      }
      return { factor: e.servings / recipe.servings, label: servingsText(e.servings), when: day(e.cookDate) };
    });
    const eaten = list.flatMap((e) => e.covers).sort(bySlot);
    const usedFor = component
      ? `Part of ${unique(eaten.map((c) => lib.recipes.get(c.recipeSlug)?.name ?? c.recipeSlug)).join(", ")}`
      : unique(eaten.map((c) => {
          const leftover = meals.some((m) => m.date === c.date && m.slot === c.slot && m.recipeSlug === c.recipeSlug && m.leftover);
          return `${mealName(c)}${leftover ? " (leftovers)" : ""}`;
        })).join(", ");
    const rows = component ? [] : data.plan.meals.filter((m) => m.recipe === recipe.name && eaten.some((c) => c.date === m.date && slotLabel(c.slot) === m.slot));
    return [{ ...cardBody(recipe, batches, lib, data.partModes), usedFor, serve: portions(rows, data) }];
  });

  const range = new Set(meals.map((m) => m.date));
  const routines = unique(data.routines.map((r) => r.recipeSlug)).flatMap((slug): RecipeCard[] => {
    const recipe = lib.recipes.get(slug);
    const mine = data.routines.filter((r) => r.recipeSlug === slug && r.dates.some((d) => range.has(d)));
    if (!recipe || !mine.length) return [];
    const servings = mine.reduce((n, r) => n + r.servings, 0);
    const dates = unique(mine.flatMap((r) => r.dates).filter((d) => range.has(d))).sort();
    return [{ ...cardBody(recipe, [{ factor: servings / recipe.servings, label: servingsText(servings), when: "" }], lib, data.partModes), usedFor: `Daily routine: ${unique(dates.map((d) => WEEKDAYS[dow(d)])).join(", ")}`, serve: "" }];
  });
  return [...cards, ...routines];
}

const whoLabel = (names: string[], everyone: number) => (everyone > 1 && names.length === everyone ? "Everyone" : names.join(", "));
const valuesOf = (r: Nutrients) => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, r[k]])) as Nutrients;

/** Rows that differ only in who eats them become one row. */
function merged<T extends { person: string }>(rows: T[], key: (r: T) => unknown[]): { first: T; names: string[] }[] {
  const groups = new Map<string, { first: T; names: string[] }>();
  for (const r of rows) {
    const k = JSON.stringify(key(r));
    const found = groups.get(k);
    if (found) found.names.push(r.person);
    else groups.set(k, { first: r, names: [r.person] });
  }
  return [...groups.values()];
}

function nutritionDays(plan: PlanExport, from: string, to: string): NutritionDay[] {
  const everyone = plan.people.length;
  const short = cellNames(plan.people);
  const named = <T extends { personId: number; person: string }>(rows: T[]) => rows.map((r) => ({ ...r, person: short.get(r.personId) ?? r.person }));
  return datesBetween(from, to).flatMap((date) => {
    const meals = named(plan.meals.filter((m) => m.date === date));
    if (!meals.length) return [];
    return [{
      label: longDay(date),
      meals: merged(meals, (m) => [m.slot, m.recipe, m.portion, m.leftover, ...NUTRIENT_KEYS.map((k) => m[k])]).map(({ first, names }) => ({
        slot: first.slot,
        recipe: first.leftover ? `${first.recipe} (leftover)` : first.recipe,
        who: whoLabel(names, everyone),
        portion: first.portion,
        values: valuesOf(first),
      })),
      totals: merged(named(plan.days.filter((d) => d.date === date)), (d) => [d.proteinTargetG, ...NUTRIENT_KEYS.map((k) => d[k])]).map(({ first, names }) => ({
        who: whoLabel(names, everyone),
        proteinPct: first.proteinPct,
        proteinTargetG: first.proteinTargetG,
        values: valuesOf(first),
      })),
    }];
  });
}

/** Undefined when `week` does not exist in the plan. */
export function buildWeekPack(data: WeekPackData, lib: Library, options: PackOptions = {}): WeekPack | undefined {
  const { plan } = data;
  const weeks = options.week == null ? plan.weeks : plan.weeks.filter((w) => w.n === options.week);
  if (weeks.length === 0) return undefined;
  const from = weeks[0]!.from;
  const to = weeks[weeks.length - 1]!.to;
  const meals = data.meals.filter((m) => m.date >= from && m.date <= to && m.servings > 0);
  const nightFor = (list: typeof meals) => buildNight({
    planId: data.planId,
    meals: list,
    recipes: lib.recipes,
    earliest: plan.startDate,
    partModes: data.partModes,
    prepDay: data.prepDay,
    routines: data.routines.map((r) => ({ ...r, dates: r.dates.filter((d) => d >= from && d <= to) })),
  });
  // Leftovers of a pot cooked for an earlier week are already in the fridge: they are not cooked again here.
  const carried = new Map<string, string>();
  if (from > plan.startDate) {
    for (const e of nightFor(data.meals.filter((m) => m.date <= to && m.servings > 0)).guide.events) {
      if (e.kind !== "recipe" || !e.covers.some((c) => c.date < from)) continue;
      for (const c of e.covers) if (c.date >= from) carried.set(mealKey(c), e.cookDate);
    }
  }
  const built = nightFor(meals.filter((m) => !carried.has(mealKey(m))));
  const night = { guide: built.guide, tasks: neededWeights(built, lib.recipes) };
  const schedule = buildScheduleModel(plan, night.tasks, { week: options.week ?? null })!;
  return {
    title: `Meal plan, ${weekTitle({ from, to })}`,
    generatedOn: plan.generatedOn,
    schedule,
    shopping: shoppingWeeks(data, weeks, options),
    prep: prepDays(data, lib, night, meals, carried),
    cards: recipeCards(data, lib, night, meals),
    nutrition: { people: plan.people, averages: plan.averages, days: nutritionDays(plan, from, to), notes: plan.notes.slice(0, 3) },
  };
}
