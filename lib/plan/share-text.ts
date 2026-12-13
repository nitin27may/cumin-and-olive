/** A week of meals as plain text, for a message or a note. Pure and browser-safe. */
import type { PlanExport } from "../export/model";
import { buildScheduleModel, shortDate, type ScheduleEntry } from "../export/schedule-model";

export interface ShareTextOptions {
  /** The household's name for the plan, if it has one. */
  name?: string | null;
  /** 1-based week. Omit for the whole plan. */
  week?: number | null;
}

/** One meal time: every main, then what is served beside them. */
function mealLine(entries: ScheduleEntry[]): string {
  const mains = entries.map((e) => (e.leftover ? `${e.name} (leftover)` : e.name)).join("; ");
  const sides = [...new Set(entries.flatMap((e) => e.sides))];
  return sides.length ? `${mains}, with ${sides.join(", ")}` : mains;
}

/** Day by day, one line per meal. Skipped meals are not on the plan, so they are not listed. Empty for an unknown week. */
export function weekShareText(plan: PlanExport, { name, week }: ShareTextOptions = {}): string {
  const model = buildScheduleModel(plan, [], { week: week ?? null });
  if (!model) return "";
  const days = model.weeks.flatMap((w) => w.days);
  const range = `${shortDate(days[0]!.date)} to ${shortDate(days[days.length - 1]!.date)}`;
  const blocks = days.map((day) => {
    const meals = model.slots.flatMap((slot) => (day.cells[slot] ? [`${slot}: ${mealLine(day.cells[slot])}`] : []));
    return [`${day.weekday} ${day.dateLabel}`, ...(meals.length ? meals : ["Nothing planned"])].join("\n");
  });
  return [`${name?.trim() || "Meal plan"}, ${range}`, ...blocks].join("\n\n");
}
