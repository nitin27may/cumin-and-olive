import { describe, expect, it } from "vitest";
import { dietProfileNotes, dietScopeText } from "../lib/plan/diet-notice";

const asha = { name: "Asha", diet: [] };
const ben = { name: "Ben", diet: ["dairy_free" as const] };

describe("what a diet switch in the wizard writes to profiles", () => {
  it("says nothing until a switch is touched, or when the choice matches the profiles", () => {
    expect(dietProfileNotes(null, [asha])).toEqual([]);
    expect(dietProfileNotes([], [asha])).toEqual([]);
    expect(dietProfileNotes(["dairy_free"], [ben])).toEqual([]);
  });

  it("names the one person whose profile changes", () => {
    expect(dietProfileNotes(["vegan"], [asha])).toEqual(["Vegan will be saved to Asha's profile."]);
  });

  it("names everyone a switch is added to or removed from", () => {
    expect(dietProfileNotes(["dairy_free", "vegan"], [asha, ben])).toEqual(["Vegan will be saved to Asha's and Ben's profiles."]);
    expect(dietProfileNotes([], [asha, ben])).toEqual(["Dairy-free will be removed from Ben's profile."]);
  });

  it("leaves out a profile this member cannot edit", () => {
    expect(dietProfileNotes(["vegan"], [asha, { ...ben, editable: false }])).toEqual(["Vegan will be saved to Asha's profile."]);
  });

  it("explains the scope before anything is switched, naming only profiles that can be written", () => {
    expect(dietScopeText([asha])).toBe("Only recipes that fit are planned or offered as swaps. A change here is saved to Asha's profile when you generate the plan, and applies to other plans too.");
    expect(dietScopeText([asha, ben])).toContain("saved to Asha's and Ben's profiles");
    expect(dietScopeText([asha, { ...ben, editable: false }])).toContain("saved to Asha's profile");
    expect(dietScopeText([{ ...ben, editable: false }])).toBe("Only recipes that fit are planned or offered as swaps.");
  });
});
