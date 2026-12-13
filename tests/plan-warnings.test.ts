import { describe, expect, it } from "vitest";
import { warningSentences } from "../lib/plan/warnings";

const people = [{ id: 1, name: "Asha" }];
const name = (slug: string) => slug;

describe("warningSentences", () => {
  it("gathers protein gaps per person and reports the largest", () => {
    const gap = (date: string, gapG: number) => ({ type: "protein_gap" as const, date, personId: "1", gapG, suggestion: "add_shake" as const });
    expect(warningSentences([gap("2026-11-02", 8), gap("2026-11-03", 21)], people, name, name)).toEqual(["Asha is short of the protein target on 2 days, by up to 21 g."]);
  });

  it("says when a slot could not be filled, and when choice is thin", () => {
    const out = warningSentences(
      [{ type: "few_options", date: "2026-11-02", slot: "breakfast", options: 0 }, { type: "few_options", date: "2026-11-02", slot: "dinner", options: 2 }],
      people, name, name,
    );
    expect(out[0]).toContain("No breakfast recipe fits");
    expect(out[1]).toContain("Few dinner recipes");
  });

  it("names unused likes and unplaced pins", () => {
    expect(warningSentences([{ type: "liked_unused", personId: "1", ingredient: "paneer" }, { type: "pinned_unplaced", recipeSlug: "dal" }], people, name, name)).toHaveLength(2);
  });
});
