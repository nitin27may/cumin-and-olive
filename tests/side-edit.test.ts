import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PlanSlotView } from "../components/PlanClient";
import { PageSkeleton } from "../components/PageSkeleton";
import { Plate } from "../components/plan/Plate";
import { WeekView } from "../components/plan/WeekView";
import { loadData } from "../lib/data/load";
import { cellNumbers } from "../lib/plan/meal-amounts";
import { buildCandidates } from "../lib/planner/candidates";
import { companionRole, minutesFor } from "../lib/planner/compose";
import { dietAllows, type DietFlag } from "../lib/planner/diet";
import { activeLimit } from "../lib/planner/rules";
import { sideAlternatives, sideChanges, type SideMeal, type SideRules } from "../lib/planner/sides";
import type { PersonTarget } from "../lib/planner/types";

const candidates = buildCandidates(loadData(process.cwd()));
const get = (slug: string) => candidates.find((c) => c.slug === slug)!;
const person = (over: Partial<PersonTarget> = {}): PersonTarget => ({ id: "1", name: "A", proteinTargetG: 90, kcalTarget: null, liked: new Set(), avoided: new Set(), ...over });
const rules = (over: Partial<SideRules> = {}, who = person()): SideRules => ({ people: [who], maxActiveMin: 30, ...over });
const main = candidates.find((c) => c.slug === "dal-tadka")!;
const starches = candidates.filter((c) => (c.course === "bread" || c.course === "side") && companionRole(c) === "starch" && c.isIndian);
const rice = starches.find((c) => c.slug.includes("rice"))!;
const meal = (over: Partial<SideMeal> = {}): SideMeal => ({
  date: "2026-11-02", slot: "dinner", recipeSlug: main.slug, locked: false, sides: [{ recipeSlug: rice.slug, servings: { "1": 1 } }], ...over,
});
const offered = (m = meal(), r = rules()) => sideAlternatives(m, rice.slug, r, candidates);

describe("what may replace a side", () => {
  it("is another dish for the same place on the plate, in a cuisine that goes with the main", () => {
    const options = offered();
    expect(options.length).toBeGreaterThan(0);
    for (const c of options) {
      expect(companionRole(c)).toBe("starch");
      expect(["indian", "indian-fusion"]).toContain(c.cuisine);
      expect(c.mealSlots).toContain("dinner");
      expect(c.slug).not.toBe(rice.slug);
    }
  });

  it.each(["vegan", "dairy_free", "no_onion_garlic"] as DietFlag[])("keeps to the %s switch", (flag) => {
    const who = person({ diet: new Set([flag]) });
    expect(offered(meal(), rules({}, who)).every((c) => dietAllows(c, [who]))).toBe(true);
  });

  it("leaves out what someone avoids, has banned or rated low", () => {
    const [first] = offered();
    const avoided = [...first!.ingredients][0]!;
    expect(offered(meal(), rules({}, person({ avoided: new Set([avoided]) }))).some((c) => c.ingredients.has(avoided))).toBe(false);
    for (const change of [{ banned: true }, { rating: 2 }]) {
      const changed = candidates.map((c) => (c.slug === first!.slug ? { ...c, ...change } : c));
      expect(sideAlternatives(meal(), rice.slug, rules(), changed).map((c) => c.slug)).not.toContain(first!.slug);
    }
  });

  it("fits the day's time limit, with a quick rice or bread allowed when the plate cannot go without one", () => {
    const tight = rules({ maxActiveMin: null, weekdayMaxActiveMin: main.activeMin });
    expect(activeLimit("2026-11-02", tight)).toBe(main.activeMin);
    const options = offered(meal(), tight);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((c) => minutesFor(c, "starch", "dinner") <= 5)).toBe(true);
    expect(offered(meal(), rules({ maxActiveMin: 0 }))).toEqual(offered(meal(), rules({ maxActiveMin: 0 })).filter((c) => c.activeMin === 0));
    // With no limit at all, nothing is left out for time.
    expect(offered(meal(), rules({ maxActiveMin: null, weekendMaxActiveMin: null }, person())).length).toBeGreaterThanOrEqual(options.length);
    expect(offered(meal({ date: "2026-11-07" }), rules({ maxActiveMin: null })).length).toBeGreaterThanOrEqual(offered().length);
  });

  it("counts the other sides' minutes, except on a reheated meal", () => {
    const vegetable = candidates.find((c) => c.course === "side" && companionRole(c) === "vegetable" && c.isIndian && c.activeMin >= 5)!;
    const two = meal({ sides: [...meal().sides!, { recipeSlug: vegetable.slug, servings: { "1": 1 } }] });
    const limit = rules({ maxActiveMin: main.activeMin + vegetable.activeMin + 5 });
    expect(sideAlternatives(two, rice.slug, limit, candidates).every((c) => c.activeMin <= 5)).toBe(true);
    expect(sideAlternatives({ ...two, isLeftover: true }, rice.slug, limit, candidates).length)
      .toBeGreaterThanOrEqual(sideAlternatives(two, rice.slug, limit, candidates).length);
  });

  it("offers nothing for a side that is not on the plate or a main that is gone", () => {
    expect(sideAlternatives(meal({ sides: [] }), rice.slug, rules(), candidates)).toEqual([]);
    expect(sideAlternatives(meal({ recipeSlug: "gone" }), rice.slug, rules(), candidates)).toEqual([]);
  });
});

describe("which meals change with a side", () => {
  const to = offered()[0]!;
  const dinner = meal();
  const lunch = meal({ date: "2026-11-03", slot: "lunch", isLeftover: true });
  const batch = meal({ date: "2026-11-03", isLeftover: true });
  const batchTwo = meal({ date: "2026-11-04", isLeftover: true, locked: true });
  const cooked = meal({ date: "2026-11-05" });
  const plan = [dinner, lunch, batch, batchTwo, cooked];
  const dates = (changes: { date: string; slot: string }[]) => changes.map((c) => `${c.date} ${c.slot}`);

  it("takes the unlocked meals reheating it along, and leaves the next cook alone", () => {
    expect(dates(sideChanges(plan, dinner, rice.slug, to, candidates))).toEqual(["2026-11-02 dinner", "2026-11-03 lunch", "2026-11-03 dinner"]);
    expect(dates(sideChanges(plan, batch, rice.slug, to, candidates))[0]).toBe("2026-11-03 dinner");
  });

  it("removes the side, or swaps it keeping about the same energy", () => {
    expect(sideChanges([dinner], dinner, rice.slug, null, candidates)[0]!.sides).toEqual([]);
    const [change] = sideChanges([dinner], dinner, rice.slug, to, candidates);
    const servings = change!.sides[0]!.servings["1"]!;
    expect(change!.sides[0]!.recipeSlug).toBe(to.slug);
    expect(servings * 4).toBe(Math.round(servings * 4));
    expect(servings).toBeGreaterThanOrEqual(0.5);
    expect(servings).toBeLessThanOrEqual(2);
    const empty = candidates.map((c) => (c.slug === to.slug ? { ...c, perServing: { ...c.perServing, kcal: 0 } } : c));
    expect(sideChanges([dinner], dinner, rice.slug, { ...to, perServing: { ...to.perServing, kcal: 0 } }, empty)[0]!.sides[0]!.servings["1"]).toBe(1);
  });

  it("never lists a dish twice, and ignores a meal without that side", () => {
    const both = meal({ sides: [...meal().sides!, { recipeSlug: to.slug, servings: { "1": 1 } }] });
    expect(sideChanges([both], both, rice.slug, to, candidates)[0]!.sides.map((s) => s.recipeSlug)).toEqual([to.slug]);
    const plain = meal({ date: "2026-11-03", slot: "lunch", isLeftover: true, sides: undefined });
    expect(sideChanges([dinner, plain], dinner, rice.slug, to, candidates)).toHaveLength(1);
    expect(sideChanges([dinner], dinner, "gone", to, candidates)).toEqual([]);
  });
});

describe("the numbers in a week view cell", () => {
  const dish = { proteinG: 10, kcal: 100, activeMin: 15, leftover: false, servings: { "1": 1, "2": 1.5 } };
  const sides = [{ proteinG: 4, kcal: 50, servings: { "1": 1, "2": 1 } }];

  it("shows the whole plate's protein and the main's hands-on time", () => {
    expect(cellNumbers({ ...dish, sides }, [{ id: 1 }])).toBe("14 g protein · 15 min hands-on");
    expect(cellNumbers({ ...dish, sides }, [{ id: 1 }, { id: 2 }])).toBe("14 to 19 g protein each · 15 min hands-on");
    expect(cellNumbers({ ...dish, servings: { "1": 1, "2": 1 } }, [{ id: 1 }, { id: 2 }])).toBe("10 g protein each · 15 min hands-on");
  });

  it("gives a leftover no time, and says nothing of protein nobody eats", () => {
    expect(cellNumbers({ ...dish, leftover: true }, [{ id: 1 }])).toBe("10 g protein");
    expect(cellNumbers(dish, [{ id: 3 }])).toBe("15 min hands-on");
  });

  it("is printed in the week view beside lock and leftover state, and not on a skipped meal", () => {
    const slot = (id: number, over: Partial<PlanSlotView>): PlanSlotView => ({
      id, date: "2026-11-02", slot: "dinner", recipeSlug: "x", recipeName: "Dal", proteinG: 20, kcal: 300, activeMin: 10, locked: false,
      servings: { "1": 1 }, image: null, thumbs: [], dense: false, lowSugar: false, light: false, leftover: false, servingG: 100, unit: null, ...over,
    });
    const html = renderToStaticMarkup(createElement(WeekView, {
      dates: [{ iso: "2026-11-02", short: "Mon", long: "Monday, Nov 2", dayNum: "02" }],
      slots: [slot(1, { locked: true }), slot(2, { slot: "lunch", leftover: true }), slot(3, { slot: "breakfast", skip: "out" })],
      days: [], people: [{ id: 1, name: "A", target: 90 }], columns: ["breakfast", "lunch", "dinner"], onOpen: () => {}, onDay: () => {},
    }));
    expect(html).toContain("20 g protein · 10 min hands-on");
    expect(html).toContain("Locked");
    expect(html).toContain("Leftover");
    // Grid and day cards each show the two cooked meals once.
    expect(html.match(/data-testid="meal-numbers"/g)).toHaveLength(4);
  });
});

describe("shared pieces", () => {
  it("puts side controls under each side only when asked", () => {
    const plate = { proteinG: 1, kcal: 1, servings: { "1": 1 }, servingG: 100, unit: null, sides: [{ slug: "r", name: "Rice", proteinG: 1, kcal: 1, servings: { "1": 1 }, servingG: 100, unit: null }] };
    const render = (withControls: boolean) => renderToStaticMarkup(createElement(Plate, {
      meal: plate, people: [{ id: 1, name: "A" }], recipeHref: (slug: string) => `/r/${slug}`,
      ...(withControls ? { sideActions: (side: { name: string }) => createElement("button", null, `Change ${side.name}`) } : {}),
    }));
    expect(render(true)).toContain("Change Rice");
    expect(render(false)).not.toContain("<button");
  });

  it("draws a skeleton with or without a title, and never a second h1", () => {
    expect(renderToStaticMarkup(createElement(PageSkeleton, { title: "Your plan" }))).toContain("Your plan");
    const untitled = renderToStaticMarkup(createElement(PageSkeleton, {}));
    expect(untitled).toContain('aria-busy="true"');
    expect(untitled).not.toContain("<h1");
    expect(get(main.slug)).toBeDefined();
  });
});
