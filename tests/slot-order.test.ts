import { describe, expect, it } from "vitest";
import { inSlotOrder } from "../lib/planner/slot-order";

describe("inSlotOrder", () => {
  it("lists meals in the order they are eaten, whatever order they were chosen in", () => {
    expect(inSlotOrder(["dinner", "shake", "breakfast", "snack", "lunch"])).toEqual(["breakfast", "lunch", "dinner", "snack", "shake"]);
  });

  it("does not change its input", () => {
    const chosen = ["dinner", "breakfast"];
    inSlotOrder(chosen);
    expect(chosen).toEqual(["dinner", "breakfast"]);
  });
});
