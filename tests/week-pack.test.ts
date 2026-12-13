import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { buildPlanExport, type ExportSlot } from "../lib/export/model";
import { besideAmount, measure, purchase } from "../lib/export/kitchen-units";
import { fallbackRuns } from "../lib/export/fonts";
import { buildCookedGroceryList, buildGroceryList } from "../lib/grocery/aggregate";
import { buildPrepGuide } from "../lib/prep/session";
import { parsePaper } from "../lib/export/paper";
import { buildPdf, shoppingSummary } from "../lib/export/pdf";
import { buildWeekPack, parseSections, type WeekPackData } from "../lib/export/week-pack-model";
import { SLOT_LABEL } from "../lib/format";
import { SLOT_ORDER } from "../lib/planner/slot-order";
import { readPdf, readPdfRuns } from "./helpers/pdf-text";

const data = loadData(path.resolve(__dirname, ".."));
const addDay = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const START = "2026-11-02";
const LONG_NAME = "Maharajakumari Venkatasubramaniam-Castellanos the Second III";
const HINDI = "प्रिया शर्मा";

const usable = (slot: string) => [...data.recipes.values()].filter((r) => r.kind === "recipe" && r.meal_slots.includes(slot as never)).map((r) => r.slug).sort();
const SLUGS = { breakfast: usable("breakfast"), lunch: usable("lunch"), snack: usable("snack"), dinner: usable("dinner") };

function packData(days: number, names: [string, string] = ["Asha", "Ben"], extra: Partial<WeekPackData> = {}): WeekPackData {
  const slots: ExportSlot[] = [];
  for (let i = 0; i < days; i++) {
    for (const [k, slot] of (["breakfast", "lunch", "snack", "dinner"] as const).entries()) {
      const list = SLUGS[slot];
      slots.push({ date: addDay(START, i), slot, recipeSlug: list[(i * 3 + k) % list.length]!, servings: { "1": 1, "2": 1.5 } });
    }
  }
  const plan = buildPlanExport({
    startDate: START, endDate: addDay(START, days - 1), generatedOn: "2026-11-01",
    people: [{ id: 1, name: names[0], proteinTargetG: 100, kcalTarget: null }, { id: 2, name: names[1], proteinTargetG: 100, kcalTarget: null }],
    slots, recipes: data.recipes, ingredients: data.ingredients, micros: data.micros,
  });
  return {
    planId: 1, plan, prepDay: null, partModes: {}, routines: [], manual: [], ticked: new Set(),
    meals: slots.map((s) => ({ date: s.date, slot: s.slot, recipeSlug: s.recipeSlug, servings: 2.5, leftover: false })),
    ...extra,
  };
}

const names = (d: WeekPackData) => [...new Set(d.meals.map((m) => data.recipes.get(m.recipeSlug)!.name))];
const squash = (s: string) => s.replace(/\s+/g, "");

describe("request parameters", () => {
  it("reads paper and sections, and refuses unknown values", () => {
    expect([parsePaper(null), parsePaper("letter"), parsePaper("A4"), parsePaper("legal")]).toEqual(["A4", "LETTER", "A4", undefined]);
    expect(parseSections(null)).toEqual(["week", "shopping", "prep", "recipes", "nutrition"]);
    expect(parseSections("recipes,week")).toEqual(["week", "recipes"]);
    expect([parseSections(""), parseSections("week,photos")]).toEqual([undefined, undefined]);
  });
});

describe("kitchen units", () => {
  it("buys whole blocks, tubs, cans and vegetables, and keeps the weight beside them", () => {
    expect(purchase("tofu-extra-firm", 960)).toEqual({ amount: "3 blocks", detail: "of 350 g, need 960 g" });
    expect(purchase("onion", 1168)).toEqual({ amount: "8 onions", detail: "about 1.17 kg" });
    expect(purchase("chickpeas-canned", 300)).toEqual({ amount: "1 can (540 mL)", detail: "of 330 g, need 300 g" });
    expect(purchase("lemon-juice", 20).amount).toBe("1 lemon");
    expect(purchase("milk-2pct", 1250).amount).toBe("1.3 L");
    expect(purchase("moong-whole-dry", 233)).toEqual({ amount: "240 g", detail: "" });
    expect(purchase("onion", 500, 900)).toEqual({ amount: "1 pack", detail: "of 900 g, need 500 g" });
  });
  it("measures spices by the spoon and produce by the piece", () => {
    expect(measure("salt-table", 3)).toBe("½ tsp (3 g)");
    expect(measure("oil-olive", 27)).toBe("2 tbsp (25 g)");
    expect(measure("onion", 150)).toBe("150 g (about 1 onion)");
    expect(measure("paneer", 212)).toBe("210 g");
  });
  it("uses whole grams for small weights, and keeps a fraction only under a gram", () => {
    expect([measure("dill-weed-fresh", 4.5), measure("dill-weed-fresh", 12.4), measure("asafoetida", 0.5)]).toEqual(["5 g", "12 g", "0.5 g"]);
  });
  it("does not print the noun twice beside a count", () => {
    const beside = (name: string, slug: string, g: number) => besideAmount(name, purchase(slug, g));
    expect(beside("Onion", "onion", 930)).toEqual({ name: "", amount: "7 onions", detail: "about 930 g" });
    expect(beside("Tomato", "tomato", 1750).name).toBe("");
    expect(beside("Lemon juice", "lemon-juice", 105)).toEqual({ name: "", amount: "3 lemons", detail: "for juice, about 105 g" });
    expect(beside("Eggplant (brinjal)", "eggplant", 600)).toEqual({ name: "", amount: "2 eggplants", detail: "brinjal, about 600 g" });
    expect(beside("Green capsicum", "capsicum-green", 500).name).toBe("Green capsicum");
    expect(beside("Paneer", "paneer", 280).name).toBe("Paneer");
    expect(beside("Dill weed", "dill-weed-fresh", 12)).toEqual({ name: "Dill weed", amount: "20 g", detail: "" });
  });
});

describe("buildWeekPack", () => {
  const d = packData(7);
  const pack = buildWeekPack(d, data)!;
  it("does not ask for last week's pot to be cooked again in a single-week pack", () => {
    const two = packData(14);
    const lunch = SLUGS.dinner[0]!;
    const sunday = addDay(START, 6);
    const monday = addDay(START, 7);
    two.meals = [
      { date: sunday, slot: "dinner", recipeSlug: lunch, servings: 2.5, leftover: false },
      { date: monday, slot: "lunch", recipeSlug: lunch, servings: 2.5, leftover: true },
    ];
    const second = buildWeekPack(two, data, { week: 2 })!;
    expect(second.prep.flatMap((p) => p.cook)).toEqual([]);
    expect(second.prep.flatMap((p) => p.fromFridge)).toEqual([`Lunch: ${data.recipes.get(lunch)!.name} (cooked Sun 8 Nov, the week before)`]);
    expect(buildWeekPack(two, data)!.prep.flatMap((p) => p.cook)).toHaveLength(1);
  });
  it("has a card for everything cooked, scaled to the planned servings", () => {
    for (const name of names(d)) expect(pack.cards.map((c) => c.name)).toContain(name);
    expect(new Set(pack.cards.map((c) => c.id)).size).toBe(pack.cards.length);
    const meal = d.meals[0]!;
    const recipe = data.recipes.get(meal.recipeSlug)!;
    const card = pack.cards.find((c) => c.name === recipe.name)!;
    expect(card.ingredients).toHaveLength(recipe.items.length);
    for (const row of card.ingredients) expect(row.amounts).toHaveLength(card.columns.length);
    expect(card.serve).toContain("Asha:");
    expect(card.steps.length).toBe(recipe.steps.length);
  });
  it("points every cooking line at a card", () => {
    const ids = new Set(pack.cards.map((c) => c.id));
    const lines = pack.prep.flatMap((p) => p.cook);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(ids, line.name).toContain(line.cardId);
  });
  it("splits shopping by week, keeps pantry apart, and lists the household's own items once", () => {
    const two = buildWeekPack(packData(14, ["Asha", "Ben"], { manual: [{ text: "Foil", checked: false }] }), data)!;
    expect(two.shopping.map((w) => w.title)).toEqual(["Mon 2 Nov to Sun 8 Nov", "Mon 9 Nov to Sun 15 Nov"]);
    expect(two.shopping.map((w) => w.extra.map((e) => e.text))).toEqual([["Foil"], []]);
    const bought = two.shopping[0]!.aisles.flatMap((a) => a.items.map((i) => i.name));
    const pantry = two.shopping[0]!.pantry.map((p) => p.name);
    expect(pantry).toContain("Salt, table");
    for (const produce of ["Lemon juice", "Ginger root", "Hot chili pepper"]) expect(pantry).not.toContain(produce);
    expect(bought.filter((n) => pantry.includes(n))).toEqual([]);
  });
  it("lists the columns in the order the app shows meals", () => {
    const shown = SLOT_ORDER.filter((s) => s !== "shake").map((s) => SLOT_LABEL[s]!);
    expect(pack.schedule.slots).toEqual(shown);
    const withShake = packData(1);
    withShake.plan.meals.push({ ...withShake.plan.meals[0]!, slot: "Shake" });
    expect(buildWeekPack(withShake, data)!.schedule.slots).toEqual([...shown, "Shake"]);
  });
  it("counts what the app counts, and says what it adds on top", () => {
    const manual = [{ text: "Foil", checked: false }];
    const one = buildWeekPack(packData(7, ["Asha", "Ben"], { manual }), data)!.shopping[0]!;
    // The Groceries page: the whole plan's list without pantry staples.
    const app = buildGroceryList(d.meals, data.recipes, data.ingredients).lines.filter((l) => !l.isPantryStaple).length;
    const items = one.aisles.flatMap((a) => a.items);
    const staples = items.filter((i) => i.staple).length;
    expect(staples).toBeGreaterThan(0);
    expect(items.length - staples).toBe(app);
    expect(shoppingSummary(one)).toBe(`${app + staples + 1} things to buy. Includes ${staples} from the app's "Check pantry" list and 1 you added, which the app's "to buy" number leaves out.`);
  });
  it("does not count what is already ticked as still to buy", () => {
    const week = (done: boolean[]) => ({ title: "", pantry: [], extra: [], aisles: [{ aisle: "Dairy", items: done.map((d) => ({ name: "Paneer", amount: "1 block", detail: "", done: d, staple: false })) }] });
    expect(shoppingSummary(week([false, true, true]))).toBe("1 thing to buy. 2 already ticked.");
    expect(shoppingSummary(week([false, false]))).toBe("2 things to buy.");
  });
  it("marks what is ticked, or leaves it out when only what is left is wanted", () => {
    const withTick = packData(7, ["Asha", "Ben"], { ticked: new Set(["onion"]), manual: [{ text: "Foil", checked: true }] });
    const find = (p: NonNullable<ReturnType<typeof buildWeekPack>>) => p.shopping[0]!.aisles.flatMap((a) => a.items).filter((i) => i.done);
    expect(find(buildWeekPack(withTick, data)!)).toHaveLength(1);
    const rest = buildWeekPack(withTick, data, { toBuyOnly: true })!;
    expect(find(rest)).toHaveLength(0);
    expect(rest.shopping[0]!.extra).toEqual([]);
  });
  it("cuts to one week, and refuses a week the plan does not have", () => {
    const two = packData(14);
    const second = buildWeekPack(two, data, { week: 2 })!;
    expect(second.shopping).toHaveLength(1);
    expect(second.schedule.weeks.map((w) => w.n)).toEqual([2]);
    expect(second.nutrition.days).toHaveLength(7);
    expect(buildWeekPack(two, data, { week: 3 })).toBeUndefined();
  });
  it("merges nutrition rows only when the portion is the same", () => {
    const same = packData(1);
    same.plan.meals.forEach((m) => { m.servings = 1; });
    const by = (servings2: number) => {
      const slot = { date: START, slot: "lunch", recipeSlug: "dal-tadka", servings: { "1": 1, "2": servings2 } };
      const plan = buildPlanExport({ startDate: START, endDate: START, generatedOn: START, people: same.plan.people, slots: [slot], recipes: data.recipes, ingredients: data.ingredients, micros: data.micros });
      return buildWeekPack({ ...same, plan, meals: [{ ...slot, servings: 1 + servings2 }] }, data)!.nutrition.days[0]!;
    };
    expect(by(1).meals.map((m) => m.who)).toEqual(["Everyone"]);
    expect(by(2).meals.map((m) => m.who)).toEqual(["Asha", "Ben"]);
  });
  it("asks to soak what the plan uses, not a whole batch of the part", () => {
    const slot = { date: START, slot: "dinner", recipeSlug: "falafel-bowl", servings: { "1": 1 } };
    const d = packData(1);
    const one = buildWeekPack({ ...d, meals: [{ ...slot, servings: 1 }] }, data)!;
    const task = one.prep.flatMap((p) => p.tonight).find((t) => t.text.startsWith("Soak chickpeas"))!;
    const card = one.cards.find((c) => c.name === "Baked falafel")!;
    expect(card.ahead[0]).toContain(task.text.slice(task.text.indexOf("(")));
    expect(Number(/\((\d+) g\)/.exec(task.text)![1])).toBeLessThan(data.recipes.get("baked-falafel")!.advance_prep[0]!.grams!);
  });
  it("puts a routine on its own card", () => {
    const routine = [...data.recipes.values()].find((r) => r.kind === "routine")!;
    const p = buildWeekPack(packData(7, ["Asha", "Ben"], { routines: [{ habitSlug: "x", recipeSlug: routine.slug, dates: [START], servings: 2 }] }), data)!;
    expect(p.cards.find((c) => c.kind === "routine")).toMatchObject({ name: routine.name, usedFor: "Daily routine: Mon", columns: [{ title: "2 servings" }] });
  });
});

describe("week pack PDF", () => {
  it.each([["A4", 595, 842], ["LETTER", 612, 792]] as const)("prints the week, shopping, prep, recipes and nutrition on %s", async (paper, short, long) => {
    const d = packData(7, ["Asha", "Ben"], { manual: [{ text: "Kitchen foil", checked: false }] });
    const pack = buildWeekPack(d, data)!;
    const pages = await readPdf(await buildPdf(pack, { paper }));
    // Week grid first, landscape, on one page.
    expect([pages[0]!.width, pages[0]!.height]).toEqual([long, short]);
    expect(pages[0]!.text).toContain("Week of Mon 2 Nov to Sun 8 Nov");
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) expect(pages[0]!.text).toContain(day);
    const at = (title: string) => pages.findIndex((p) => p.text.startsWith(title));
    const [shopping, prep, nutrition] = ["Shopping list", "Prep plan", "Appendix: nutrition"].map(at) as [number, number, number];
    // The cards may start under the end of the prep plan.
    const cards = pages.findIndex((p) => p.text.includes("Recipe cards"));
    expect(shopping).toBe(1);
    expect(prep).toBeGreaterThan(shopping);
    expect(cards).toBeGreaterThanOrEqual(prep);
    expect(nutrition).toBeGreaterThan(cards);
    for (const p of pages.slice(shopping, nutrition)) expect([p.width, p.height]).toEqual([short, long]);
    for (const p of pages.slice(nutrition)) expect([p.width, p.height]).toEqual([long, short]);
    const shop = pages.slice(shopping, prep).map((p) => p.text).join(" ");
    expect(shop).toContain("Kitchen foil");
    expect(shop).toContain("Check you have");
    const cardText = squash(pages.slice(cards, nutrition).map((p) => p.text).join(" "));
    for (const name of names(d)) expect(cardText, name).toContain(squash(name));
    expect(cardText).toContain("Donewhen:");
    // Page references resolve to the page the card is on.
    const first = pack.prep.flatMap((x) => x.cook)[0]!;
    const cardPage = Number(new RegExp(`Make ${first.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*?Card p\\. (\\d+)`).exec(pages[prep]!.text)?.[1]);
    expect(pages[cardPage - 1]!.text).toContain(first.name);
    expect(pages.length).toBeLessThanOrEqual(20);
    expect(pages[pages.length - 1]!.text).toContain(`Page ${pages.length} of ${pages.length}`);
  }, 30_000);

  it.each(["A4", "LETTER"] as const)("keeps the card page reference apart from the line it belongs to on %s", async (paper) => {
    const pack = buildWeekPack(packData(14), data)!;
    const pages = await readPdfRuns(await buildPdf(pack, { paper, sections: ["prep", "recipes"] }));
    let references = 0;
    for (const runs of pages) {
      for (const ref of runs.filter((r) => r.text.startsWith("Card p."))) {
        references++;
        const before = runs.filter((r) => Math.abs(r.base - ref.base) < 2 && r.left < ref.left);
        expect(Math.min(...before.map((r) => ref.left - r.right))).toBeGreaterThanOrEqual(10);
      }
      // An unresolved reference prints as its placeholder.
      expect(runs.map((r) => r.text).join(" ")).not.toContain("00000");
    }
    expect(references).toBe(pack.prep.flatMap((p) => p.cook).length);
  }, 30_000);

  it("starts the recipe cards under the end of the prep plan, with each reference still naming the card's page", async () => {
    const pack = buildWeekPack(packData(7), data)!;
    const pages = (await readPdf(await buildPdf(pack, { sections: ["prep", "recipes"] }))).map((p) => p.text);
    const at = pages.findIndex((t) => t.includes("Recipe cards"));
    expect(pages[at]!.startsWith("Recipe cards")).toBe(false);
    expect(pages[at]).toContain(pack.cards[0]!.name);
    for (const line of pack.prep.flatMap((p) => p.cook)) {
      const name = line.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const page = Number(new RegExp(`Make ${name}.*?Card p\\. (\\d+)`).exec(pages.join(" "))?.[1]);
      expect(pages[page - 1], line.name).toContain(line.name);
    }
  }, 30_000);

  it("keeps the pantry check in one piece under the shopping list", async () => {
    const pack = buildWeekPack(packData(14), data)!;
    const pages = (await readPdf(await buildPdf(pack, { paper: "LETTER", sections: ["shopping"] }))).map((p) => squash(p.text));
    for (const week of pack.shopping) {
      const names = week.pantry.map((p) => squash(p.name));
      expect(pages.some((t) => t.includes("Checkyouhave") && names.every((n) => t.includes(n)))).toBe(true);
    }
  }, 30_000);

  it("holds a two-week plan: a grid page and a shopping list for each week", async () => {
    const pages = await readPdf(await buildPdf(buildWeekPack(packData(14, [LONG_NAME, "Ben"]), data)!, { sections: ["week", "shopping"] }));
    expect(pages[0]!.text).toContain("Week of Mon 2 Nov to Sun 8 Nov");
    expect(pages[1]!.text).toContain("Week of Mon 9 Nov to Sun 15 Nov");
    expect(pages.filter((p) => p.text.startsWith("Shopping list")).length).toBe(2);
  }, 30_000);

  it("keeps a 60-character name whole", async () => {
    expect(LONG_NAME).toHaveLength(60);
    const pages = await readPdf(await buildPdf(buildWeekPack(packData(7, [LONG_NAME, "Ben"]), data)!));
    const all = squash(pages.map((p) => p.text).join(""));
    expect(pages[0]!.text).toContain("Monday");
    expect(squash(pages[0]!.text)).toContain(squash(LONG_NAME));
    expect(all).toContain(squash(`Each plate. ${LONG_NAME}:`));
  }, 30_000);

  it("prints only the sections asked for, starting portrait when there is no week grid", async () => {
    const pages = await readPdf(await buildPdf(buildWeekPack(packData(3), data)!, { sections: ["shopping"] }));
    expect(pages[0]!.text).toContain("Shopping list");
    expect([pages[0]!.width, pages[0]!.height]).toEqual([595, 842]);
    expect(pages.map((p) => p.text).join(" ")).not.toContain("Recipe cards");
  });

  it("copies words with 'fi' correctly, and prints Devanagari and Gurmukhi names", async () => {
    const manual = [{ text: "Fine filter coffee for the fixture", checked: false }, { text: "ਪਨੀਰ and हल्दी", checked: false }];
    const pages = await readPdf(await buildPdf(buildWeekPack(packData(1, [HINDI, "Ben"], { manual }), data)!, { sections: ["shopping", "nutrition"] }));
    const all = pages.map((p) => p.text).join(" ");
    expect(all).toContain("Fine filter coffee for the fixture");
    // Extraction order of Indic vowel signs varies between readers, so assert on the consonants.
    expect(all).toMatch(/श.*म/);
    expect(all).toContain("ਨ");
  });
  it("splits only the runs Roboto cannot draw", () => {
    expect(fallbackRuns("Paneer bowl")).toBe("Paneer bowl");
    expect(fallbackRuns("Asha आशा ji")).toEqual([{ text: "Asha " }, { text: "आशा", font: "NotoDevanagari" }, { text: " ji" }]);
  });
});

describe("shopping by the week food is cooked", () => {
  const sunday = addDay(START, 6);
  const monday = addDay(START, 7);
  const tuesday = addDay(START, 8);
  const dal = "dal-tadka";

  function planned(slots: ExportSlot[], extra: { prepDay?: WeekPackData["prepDay"]; partModes?: WeekPackData["partModes"] } = {}): WeekPackData {
    const endDate = addDay(START, 13);
    const plan = buildPlanExport({
      startDate: START, endDate, generatedOn: START, people: [{ id: 1, name: "Asha", proteinTargetG: 100, kcalTarget: null }],
      slots, recipes: data.recipes, ingredients: data.ingredients, micros: data.micros, ...extra,
    });
    return {
      planId: 1, plan, prepDay: extra.prepDay ?? null, partModes: extra.partModes ?? {}, routines: [], manual: [], ticked: new Set(),
      meals: slots.map((s) => ({ date: s.date, slot: s.slot, recipeSlug: s.recipeSlug, servings: s.servings["1"]!, leftover: s.isLeftover ?? false })),
    };
  }
  const meal = (date: string, slot: string, recipeSlug: string, isLeftover = false): ExportSlot => ({ date, slot, recipeSlug, servings: { "1": 2 }, isLeftover });
  const weekTotals = (d: WeekPackData) => [0, 1].map((w) => d.plan.grocery.reduce((s, g) => s + g.weekG[w]!, 0));
  const cooks = (d: WeekPackData, week: number) => buildWeekPack(d, data, { week })!.prep.flatMap((p) => p.cook.map((c) => c.name));

  it("buys a pot eaten across two weeks, with its parts, for the week it is cooked", () => {
    const d = planned([meal(sunday, "dinner", "falafel-bowl"), meal(monday, "lunch", "falafel-bowl", true)]);
    const [first, second] = weekTotals(d);
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);
    for (const g of d.plan.grocery) expect(Math.abs(g.weekG[0]! - g.needG), g.item).toBeLessThanOrEqual(1);
    expect(buildWeekPack(d, data, { week: 2 })!.shopping[0]!.aisles).toEqual([]);
  });

  it("puts the cooking and the shopping in the same week when the prep day falls before the week it is eaten", () => {
    const d = planned([meal(monday, "dinner", dal), meal(tuesday, "dinner", dal)], { prepDay: 7 });
    const [first, second] = weekTotals(d);
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);
    expect(cooks(d, 1)).toContain(data.recipes.get(dal)!.name);
    expect(cooks(d, 2)).toEqual([]);
    expect(buildWeekPack(d, data, { week: 2 })!.prep.flatMap((p) => p.fromFridge)).toHaveLength(2);
  });

  it("still adds up to the whole plan, week by week", () => {
    const d = packData(14);
    for (const g of d.plan.grocery) expect(Math.abs(g.weekG[0]! + g.weekG[1]! - g.needG), g.item).toBeLessThanOrEqual(1);
  });

  it("leaves out a part you already have, and lists the ready-made one you buy under its meal", () => {
    const bowl = [{ date: sunday, slot: "dinner", recipeSlug: "falafel-bowl", servings: 2 }];
    const cooked = (partModes: WeekPackData["partModes"]) => buildCookedGroceryList(buildPrepGuide(bowl, data.recipes, { earliest: START, partModes }).events, data.recipes, data.ingredients, partModes);
    for (const modes of [{}, { hummus: "have" }, { hummus: "buy" }] as WeekPackData["partModes"][]) {
      const eaten = buildGroceryList(bowl, data.recipes, data.ingredients, modes).lines;
      expect(cooked(modes).lines.map((l) => [l.ingredient, Math.round(l.grams), l.recipes])).toEqual(eaten.map((l) => [l.ingredient, Math.round(l.grams), l.recipes]));
    }
    expect(cooked({ hummus: "buy" }).lines.find((l) => l.ingredient === "hummus-commercial")?.recipes).toEqual(["falafel-bowl"]);
  });
});
