import { describe, expect, it } from "vitest";
import { currentPlan, followingPlan, lastEndedPlan, overlapping, planTiming } from "../lib/plan/current";

const plan = (id: number, startDate: string, endDate: string) => ({ id, startDate, endDate });
const last = plan(1, "2026-11-02", "2026-11-08");
const next = plan(2, "2026-11-16", "2026-11-22");
const thisWeek = plan(3, "2026-11-09", "2026-11-15");
const later = plan(4, "2026-11-30", "2026-12-06");

describe("choosing the current plan by date", () => {
  it("takes the plan covering today, not the newest one", () => {
    expect(currentPlan([later, thisWeek, next, last], "2026-11-09")).toBe(thisWeek);
    expect(currentPlan([later, thisWeek, next, last], "2026-11-15")).toBe(thisWeek);
  });

  it("takes the next one to start when none covers today", () => {
    expect(currentPlan([later, next, last], "2026-11-10")).toBe(next);
  });

  it("has no current plan when every plan is over", () => {
    expect(currentPlan([last, thisWeek], "2026-11-16")).toBeUndefined();
    expect(currentPlan([], "2026-11-16")).toBeUndefined();
    expect(lastEndedPlan([last, thisWeek], "2026-11-16")).toBe(thisWeek);
  });

  it("prefers the newer of two plans for the same days", () => {
    const redo = plan(9, "2026-11-09", "2026-11-15");
    expect(currentPlan([thisWeek, redo], "2026-11-10")).toBe(redo);
  });

  it("finds the following plan and overlaps", () => {
    expect(followingPlan([later, next, thisWeek], thisWeek)).toBe(next);
    expect(followingPlan([thisWeek], thisWeek)).toBeUndefined();
    expect(overlapping([last, thisWeek, next], "2026-11-08", "2026-11-09").map((p) => p.id)).toEqual([1, 3]);
    expect(planTiming(last, "2026-11-08")).toBe("current");
  });
});
