/**
 * Which saved plan is "the plan": the one covering today, else the next one to start, else none. Plans are chosen by
 * date, never by when they were made, so planning next week does not take this week off the screen.
 */
export interface DatedPlan {
  id: number;
  startDate: string;
  endDate: string;
}

export type PlanTiming = "current" | "upcoming" | "past";

export function planTiming(plan: DatedPlan, today: string): PlanTiming {
  return plan.endDate < today ? "past" : plan.startDate > today ? "upcoming" : "current";
}

export function currentPlan<T extends DatedPlan>(plans: readonly T[], today: string): T | undefined {
  // Two plans for the same days: the newer one replaces the older.
  const covering = plans.filter((p) => planTiming(p, today) === "current").sort((a, b) => b.id - a.id)[0];
  if (covering) return covering;
  return plans.filter((p) => planTiming(p, today) === "upcoming").sort((a, b) => a.startDate.localeCompare(b.startDate) || b.id - a.id)[0];
}

/** The plan that starts after `plan` does, soonest first: its first night-before tasks can fall inside this plan's days. */
export function followingPlan<T extends DatedPlan>(plans: readonly T[], plan: DatedPlan): T | undefined {
  return plans.filter((p) => p.id !== plan.id && p.startDate > plan.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate) || b.id - a.id)[0];
}

export function lastEndedPlan<T extends DatedPlan>(plans: readonly T[], today: string): T | undefined {
  return plans.filter((p) => planTiming(p, today) === "past").sort((a, b) => b.endDate.localeCompare(a.endDate) || b.id - a.id)[0];
}

/** Plans sharing at least one day with the range. */
export function overlapping<T extends Omit<DatedPlan, "id">>(plans: readonly T[], startDate: string, endDate: string): T[] {
  return plans.filter((p) => p.startDate <= endDate && p.endDate >= startDate);
}
