import { describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { PAGE_SIZE, pageCount, visiblePage } from "../lib/filters/paging";
import { applyFilters, parseFilterParams } from "../lib/filters";
import { recipeFilters } from "../lib/filters/recipes";
import { libraryRecipeCards } from "../lib/library/anonymous";

describe("paging", () => {
  it("clamps the page to the list and ignores anything that is not a number", () => {
    for (const bad of [null, "", "0", "-2", "abc", "1.5"]) expect(pageCount(bad, 289), String(bad)).toBe(1);
    expect(pageCount("3", 289)).toBe(3);
    expect(pageCount("999", 289)).toBe(Math.ceil(289 / PAGE_SIZE));
    expect(pageCount("4", 0)).toBe(1);
  });

  it("shows whole pages from the start of the list", () => {
    const items = Array.from({ length: PAGE_SIZE * 2 + 5 }, (_, i) => i);
    expect(visiblePage(items, 1)).toHaveLength(PAGE_SIZE);
    expect(visiblePage(items, 3)).toEqual(items);
  });
});

describe("recipe cards from the real library", () => {
  const cards = libraryRecipeCards(loadData(process.cwd()));
  const shown = (query: string) => applyFilters(recipeFilters, cards, parseFilterParams(recipeFilters, query));

  it("gives every meal a course and no part of a meal one", () => {
    for (const card of cards) expect(card.course === null, card.slug).toBe(card.kind === "component");
  });

  it("offers something for every course, cuisine and diet filter", () => {
    for (const facet of recipeFilters.facets.filter((f) => ["course", "cuisine", "diet"].includes(f.key))) {
      for (const option of facet.options) expect(shown(`${facet.key}=${option.value}`).length, `${facet.key}=${option.value}`).toBeGreaterThan(0);
    }
  });
});
