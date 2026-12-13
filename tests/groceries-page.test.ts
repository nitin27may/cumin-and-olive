import path from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { GroceryClient, type GroceryLineView } from "../components/GroceryClient";
import { loadData } from "../lib/data/load";
import { catalogByHabit, getRoutineCatalog } from "../lib/routines/catalog";
import GroceriesPage from "../app/groceries/page";

const data = loadData(path.resolve(__dirname, ".."));
const START = "2026-11-02";
const dates = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(`${START}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
const habit = [...catalogByHabit(getRoutineCatalog(data)).keys()][0]!;

const view = {
  id: 1, startDate: START, endDate: dates[13], dates, prepDay: null, input: { prepStyle: "leftovers" },
  // Dinner on the last day of week 1, eaten again for lunch on the first day of week 2.
  slots: [
    { date: dates[6], slot: "dinner", recipeSlug: "dal-tadka", servings: { "1": 2 }, isLeftover: false },
    { date: dates[7], slot: "lunch", recipeSlug: "dal-tadka", servings: { "1": 2 }, isLeftover: true },
  ],
};
const routines = [{ habitSlug: habit, days: [1, 2, 3, 4, 5, 6, 7], servings: 1, personId: 1 }];

vi.mock("../lib/auth/access", () => ({ requirePageMember: vi.fn() }));
vi.mock("../lib/auth/public-access", () => ({ optionalPageMember: vi.fn(async () => true) }));
vi.mock("../lib/auth/session-cookie", () => ({ hasSessionCookie: vi.fn(async () => true) }));
vi.mock("../lib/server/context", () => ({ getData: () => data, getDb: vi.fn() }));
vi.mock("../lib/server/queries", () => ({
  currentPlanId: vi.fn(async () => 1),
  getHouseholdSettings: vi.fn(async () => ({ timeZone: "UTC", locale: "en-CA", paper: "a4", complete: true })),
  listPlans: vi.fn(async () => []),
  getPlanView: vi.fn(async () => view),
  getPartModes: vi.fn(async () => ({})),
  getPlanRoutines: vi.fn(async () => routines),
  groceryChecks: vi.fn(async () => ({ checked: new Set<string>(), manual: [] })),
  getPhotoIndex: vi.fn(async () => ({ ingredients: new Map() })),
}));

function find(node: ReactNode): ReactElement<{ lines: GroceryLineView[] }> | undefined {
  if (Array.isArray(node)) return node.map(find).find(Boolean);
  if (!isValidElement<{ children?: ReactNode; lines: GroceryLineView[] }>(node)) return undefined;
  return node.type === GroceryClient ? node : find(node.props.children);
}

const lines = async (w?: string) => find(await GroceriesPage({ searchParams: Promise.resolve(w === undefined ? {} : { w }) }))!.props.lines;
const grams = (list: GroceryLineView[]) => new Map(list.map((l) => [l.slug, l.needG]));

describe("groceries page by week", () => {
  it("lists a pot under the week it is cooked, and only that week's routines", async () => {
    const [whole, first, second] = [grams(await lines()), grams(await lines("0")), grams(await lines("1"))];
    for (const [slug, total] of whole) expect((first.get(slug) ?? 0) + (second.get(slug) ?? 0), slug).toBeCloseTo(total, 6);
    // Week 2 cooks nothing, so all that is left on it is a week of the daily routine.
    const routine = data.recipes.get(catalogByHabit(getRoutineCatalog(data)).get(habit)!.recipeSlug)!;
    const needed = routine.items.flatMap((i) => ("ingredient" in i && i.ingredient !== "water-tap" ? [[i.ingredient, (i.grams / routine.servings) * 7] as const] : []));
    expect([...second.keys()].sort()).toEqual(needed.map(([slug]) => slug).sort());
    for (const [slug, g] of needed) expect(second.get(slug), slug).toBeCloseTo(g, 6);
  });
});
