import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "./helpers/db";
import type { DbHandle } from "./helpers/db";
import * as s from "../lib/db/schema";
import { setupCuisines } from "../lib/planner/cuisine";
import { insertPlanSetup, type PlanSetupValues } from "../lib/server/plan-setup";

let h: DbHandle;
beforeEach(async () => { h = await openDb(); });
afterEach(() => h.close());

const base: PlanSetupValues = {
  personIds: [1], startDate: "2026-12-14", endDate: "2026-12-20", mealTypes: ["dinner"], maxActiveMin: null,
  healthFocus: { nutrientDense: true, lowSugar: true, light: true }, prepStyle: "leftovers", createdAt: "2026-12-13T10:00:00.000Z",
};

describe("stored cuisine choices", () => {
  it("stores the choices beside a slider value, and reads a row without them by that value", async () => {
    for (const extra of [{ cuisines: [] }, { cuisines: ["mexican" as const] }, { cuisineBalance: 1 }]) {
      await h.db.transaction((tx) => insertPlanSetup(tx, { ...base, ...extra }));
    }
    const rows = await h.db.select().from(s.planSetups).orderBy(s.planSetups.id);
    expect(rows.map((r) => [r.cuisines, r.cuisineBalance])).toEqual([[[], 0.6], [["mexican"], 0], [null, 1]]);
    expect(rows.map((r) => setupCuisines(r.cuisines, r.cuisineBalance))).toEqual([[], ["mexican"], ["indian"]]);
  });
});
