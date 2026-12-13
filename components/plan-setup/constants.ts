import type { IsoWeekday } from "@/lib/routines/types";
import { NO_LIMIT } from "@/lib/plan/wizard";
import type { MealType, PrepStyle, TimeChoice } from "@/lib/plan/wizard";
import { formatDate, type Locale } from "@/lib/locale";

export const MEALS: { id: MealType; label: string }[] = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "snack", label: "Snack" },
  { id: "shake", label: "Shake" },
];

export const STYLE_LABEL: Record<PrepStyle, string> = { variety: "Variety", leftovers: "Cook once, eat twice", batch: "Batch cook" };

export const STYLE_OPTIONS: [PrepStyle, string, string][] = [
  ["variety", "Variety", "Different meals every day. Most cooking."],
  ["leftovers", "Cook once, eat twice", "Dinner is eaten again as the next day's lunch."],
  ["batch", "Batch cook", "Each lunch repeats for 2 to 3 days. Least cooking."],
];

export const timeChoiceLabel = (limit: TimeChoice): string => (limit === NO_LIMIT ? "No limit" : `${limit} minutes`);

export function timeLimitSummary(weekday: TimeChoice, weekend: TimeChoice): string {
  const of = (limit: TimeChoice) => (limit === NO_LIMIT ? "no limit" : `${limit} minutes or less`);
  return weekday === weekend ? `Every day ${of(weekday)}` : `Weekdays ${of(weekday)}, weekends ${of(weekend)}`;
}

export const WEEKDAY_NAME: Record<IsoWeekday, string> = { 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday", 7: "Sunday" };

export function fmtRange(start: string, end: string, locale?: Locale): string {
  const f = (d: string) => formatDate(d, { weekday: "short", month: "short", day: "numeric" }, locale);
  return `${f(start)} to ${f(end)}`;
}

export function listNames(list: string[], max = 4): string {
  if (list.length === 0) return "None";
  return list.length > max ? `${list.slice(0, max).join(", ")} and ${list.length - max} more` : list.join(", ");
}
