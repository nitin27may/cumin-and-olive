import { cuisineNames } from "../planner/cuisine";
import { formatDay } from "../planner/dates";
import { dinnerPhrase } from "../planner/dinner-style";
import type { PlanWarning } from "../planner/types";
import type { Locale } from "../locale";

/** A problem with the plan as it stands. A note without one is only worth knowing. */
export type PlanProblem = "diet" | "empty" | "protein" | "energy";

export interface PlanNote {
  text: string;
  problem?: PlanProblem;
}

const PROBLEM_WORD: Record<PlanProblem, string> = { diet: "diet", empty: "empty meals", protein: "protein", energy: "energy" };
const PROBLEM_TITLE: Record<PlanProblem, string> = { diet: "Some meals are not in your diet", empty: "Some meals are empty", protein: "Protein is under target", energy: "Energy is low" };

/** Splits notes into the problems, under a title that names them, and everything else. */
export function splitNotes(notes: readonly PlanNote[]): { problems: { title: string; texts: string[] } | null; rest: string[] } {
  const rest = notes.flatMap((n) => (n.problem ? [] : [n.text]));
  const found = (Object.keys(PROBLEM_WORD) as PlanProblem[]).filter((kind) => notes.some((n) => n.problem === kind));
  if (!found.length) return { problems: null, rest };
  const title = found.length === 1 ? PROBLEM_TITLE[found[0]!] : `Check this plan: ${found.map((kind) => PROBLEM_WORD[kind]).join(", ")}`;
  return { problems: { title, texts: found.flatMap((kind) => notes.filter((n) => n.problem === kind).map((n) => n.text)) }, rest };
}

const SLOT_WORD: Record<string, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner", snack: "snack", shake: "shake" };

/**
 * What the plan could not do, one sentence per kind, marked when it is a problem. Protein gaps and thin choice repeat day after day, so
 * they are gathered rather than listed per meal.
 */
export function warningSentences(
  warnings: readonly PlanWarning[],
  people: readonly { id: number; name: string }[],
  recipeName: (slug: string) => string,
  ingredientName: (slug: string) => string,
  locale?: Locale,
): PlanNote[] {
  const nameOf = (id: string) => people.find((p) => String(p.id) === id)?.name ?? "Someone";
  const out: PlanNote[] = [];
  for (const person of people) {
    const gaps = warnings.flatMap((w) => (w.type === "protein_gap" && w.personId === String(person.id) ? [w] : []));
    if (!gaps.length) continue;
    const worst = Math.max(...gaps.map((g) => g.gapG));
    const when = gaps.length === 1 ? `on ${formatDay(gaps[0]!.date, locale).long}` : `on ${gaps.length} days`;
    out.push({ problem: "protein", text: `${person.name} is short of the protein target ${when}, by up to ${worst} g.` });
  }
  const thin = warnings.flatMap((w) => (w.type === "few_options" ? [w] : []));
  for (const slot of new Set(thin.map((w) => w.slot))) {
    const fewest = Math.min(...thin.filter((w) => w.slot === slot).map((w) => w.options));
    out.push(fewest === 0
      ? { problem: "empty", text: `No ${SLOT_WORD[slot]} recipe fits your choices on some days, so those are empty. Allow more cooking time or remove an avoided ingredient.` }
      : { text: `Few ${SLOT_WORD[slot]} recipes fit your choices (${fewest} on some days), so they repeat more often.` });
  }
  for (const person of people) {
    const gaps = warnings.flatMap((w) => (w.type === "energy_gap" && w.personId === String(person.id) ? [w] : []));
    if (!gaps.length) continue;
    const worst = Math.max(...gaps.map((g) => g.gapKcal));
    const when = gaps.length === 1 ? `on ${formatDay(gaps[0]!.date, locale).long}` : `on ${gaps.length} days`;
    out.push({ problem: "energy", text: `${person.name}'s meals are low in energy ${when}, by up to ${worst} kcal. Add a snack or raise a portion.` });
  }
  // Turning a switch on after planning can rule out much of a week, so these are gathered into one sentence.
  const off = warnings.flatMap((w) => (w.type === "off_diet" ? [w] : []));
  if (off.length === 1) out.push({ problem: "diet", text: `${recipeName(off[0]!.recipeSlug)} on ${formatDay(off[0]!.date, locale).long} does not fit the diet switches. Swap it, or turn the switch off.` });
  if (off.length > 1) {
    const names = [...new Set(off.map((w) => recipeName(w.recipeSlug)))];
    const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
    out.push({ problem: "diet", text: `${off.length} meals do not fit the diet switches: ${names.slice(0, 3).join(", ")}${more}. Regenerate the plan or swap them, or turn the switch off. Locked meals stay until you unlock them.` });
  }
  for (const w of warnings) {
    if (w.type === "other_cuisine") out.push({ text: `${w.meals} of ${w.of} meals ${w.meals === 1 ? "is" : "are"} not ${cuisineNames(w.cuisines)}. Where too few recipes of your cuisines fit, others fill the gap.` });
    if (w.type === "other_dinner") out.push({ text: `${w.meals} of ${w.of} dinners ${w.meals === 1 ? "is" : "are"} not ${dinnerPhrase(w.choice)}. Where too few recipes fit, other dinners fill the gap.` });
    if (w.type === "liked_unused") out.push({ text: `${ingredientName(w.ingredient)}, which ${nameOf(w.personId)} likes, is not in this plan.` });
    if (w.type === "pinned_unplaced") out.push({ text: `${recipeName(w.recipeSlug)} could not be placed. No meal time or day in this plan fits it.` });
  }
  return [...new Map(out.map((note) => [note.text, note])).values()];
}
