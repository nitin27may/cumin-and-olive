import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CookMode } from "../components/CookMode";
import { GroceryClient, groceryShareText } from "../components/GroceryClient";
import type { GroceryLineView } from "../components/GroceryClient";
import { PrepClient } from "../components/PrepClient";
import type { PrepSessionView } from "../components/PrepClient";
import { loadData } from "../lib/data/load";
import { prepareCook } from "../lib/recipes/cookplan";

vi.mock("@/app/actions", () => ({ addManualItem: vi.fn(), removeManualItem: vi.fn(), setGroceryChecked: vi.fn(), setManualChecked: vi.fn(), setPrepDone: vi.fn() }));
vi.mock("@/components/auth/RequireAccount", () => ({ useRequireAccount: () => ({ require: vi.fn() }) }));

const count = (html: string, text: string) => html.split(text).length - 1;

/** The class list of the first element whose content starts with the text. */
function classOf(html: string, text: string): string {
  const before = html.slice(0, html.indexOf(`>${text}`));
  return before.slice(before.lastIndexOf('class="') + 7).split('"')[0]!;
}

const data = loadData(path.resolve(__dirname, ".."));
const recipe = data.recipes.get("overnight-oats-yogurt")!;
// One step, so the first render is also the last step, with both the technique and Done.
const input = prepareCook({ ...recipe, steps: recipe.steps.slice(0, 1) }, data.recipes, data.ingredients, {}, 1);

const cook = () => renderToStaticMarkup(createElement(CookMode, {
  slug: "overnight-oats-yogurt", name: "Protein overnight oats", servings: 1, planId: null, input, ingredients: [], links: [],
  techniques: { "high-protein-snacks": { title: "Building a fast high-protein snack", body: "" } },
}));

describe("cook mode", () => {
  it("leaves the Done link in the primary button colours, which pass contrast in both themes", () => {
    const classes = classOf(cook(), "Done</a>");
    expect(classes).toContain("text-primaryfg");
    expect(classes).not.toContain("text-white");
    expect(classes).not.toContain("bg-ok");
  });

  it("lets the technique button wrap and shows the whole meal name", () => {
    const html = cook();
    expect(html).toContain("whitespace-normal!");
    expect(classOf(html, "Protein overnight oats</h1>")).not.toContain("truncate");
  });
});

const session = (date: string): PrepSessionView => ({
  date, label: `${date}: batch cooking`, activeMin: 10, wallMin: 20, equipment: [],
  events: [{
    id: `e-${date}`, kind: "recipe", slug: "dal", name: "Dal", cookDate: date, cookLabel: date, headline: "Cook 2 servings", useByLabel: date,
    covers: [], activeMin: 10, totalMin: 20, passiveMin: 0, startFirst: false, equipment: [], ingredients: [], steps: [], storage: "", done: false,
  }],
});

describe("prep guide", () => {
  it("says how to finish a session once, however many sessions there are", () => {
    const html = renderToStaticMarkup(createElement(PrepClient, {
      planId: 1, rangeLabel: "A week", night: [], eat: [], freshCount: 0, sessions: [session("2026-12-14"), session("2026-12-15")],
    }));
    expect(count(html, "Cool everything within 2 hours")).toBe(1);
    expect(html).toContain("Finish every session");
  });
});

describe("grocery list", () => {
  it("draws its own checkboxes and gives the recipe line two lines", () => {
    const html = renderToStaticMarkup(createElement(GroceryClient, {
      planId: 1, rangeLabel: "A week", weeks: [], singleUse: 0, manual: [{ id: 1, text: "Dish soap", checked: false }],
      lines: [{ slug: "milk", name: "Milk", state: "ready", aisle: "dairy", image: null, needG: 100, buyG: 100, packs: null, pantry: false, recipes: ["Oats"], checked: false }],
    }));
    expect(count(html, 'type="checkbox"')).toBe(2);
    expect(count(html, "appearance-none")).toBe(2);
    expect(html).toContain("line-clamp-2");
    expect(html).not.toContain("truncate");
  });
});

const line = (slug: string, name: string, pantry: boolean, grams: number): GroceryLineView => ({
  slug, name, state: "ready", aisle: "dairy", image: null, needG: grams, buyG: grams, packs: null, pantry, recipes: ["Oats"], checked: false,
});

describe("grocery Share and Copy", () => {
  const lines = [line("milk", "Milk", false, 100), line("paneer", "Paneer", false, 200), line("lemon-juice", "Lemon juice", true, 30), line("salt", "Salt", true, 5)];
  const own = [{ id: 1, text: "Dish soap", checked: false }, { id: 2, text: "Fruit", checked: true }];

  it("lists what to buy, then the pantry items to check, leaving out what is ticked", () => {
    expect(groceryShareText(lines, { paneer: true, salt: true }, own)).toBe("Milk: 100 g\nDish soap\n\nCheck you have:\nLemon juice: 30 g");
  });

  it("names a pinch without an amount", () => {
    expect(groceryShareText([line("hing", "Asafoetida", true, 0.4)], {}, [])).toBe("Check you have:\nAsafoetida");
  });

  it("has no check heading once every pantry item is ticked", () => {
    expect(groceryShareText(lines, { "lemon-juice": true, salt: true }, [])).toBe("Milk: 100 g\nPaneer: 200 g");
  });

  it("still sends the pantry items when there is nothing left to buy", () => {
    expect(groceryShareText(lines, { milk: true, paneer: true }, [])).toBe("Check you have:\nLemon juice: 30 g\nSalt: 5 g");
  });

  it("says on the page how many pantry items there are to check, apart from the count to buy", () => {
    const html = renderToStaticMarkup(createElement(GroceryClient, { planId: 1, rangeLabel: "A week", weeks: [], singleUse: 0, manual: [], lines }));
    expect(html.replace(/<[^>]+>/g, "")).toContain("2to buy");
    expect(html.replace(/<[^>]+>/g, "")).toContain("Plus 2 to check you have, under Check pantry.");
  });
});
