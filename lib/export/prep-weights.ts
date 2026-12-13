import type { NightResult, NightTask } from "../prep/night";
import type { Recipe } from "../schemas";

/** Weights to soak or marinate are rounded up to 5 g, never down. */
export const soakGrams = (g: number) => Math.ceil(g / 5 - 1e-9) * 5;

/**
 * The prep guide rounds a part up to whole batches, so its night-before weights can exceed what the recipes use, and
 * what the shopping list buys. Printed sheets sit beside that list, so they state the weight the plan needs.
 */
export function neededWeights({ guide, tasks }: NightResult, recipes: ReadonlyMap<string, Recipe>): NightTask[] {
  return tasks.map((t) => {
    if (t.source !== "component") return t;
    const advance = recipes.get(t.slug)?.advance_prep[t.index];
    if (!advance?.grams) return t;
    const needed = guide.events
      .filter((e) => e.kind === "component" && e.slug === t.slug && e.advance.some((a) => a.index === t.index && a.dueDate === t.dueDate))
      .reduce((sum, e) => sum + (advance.grams! * (e.neededG ?? 0)) / (e.yieldG || 1), 0);
    return needed > 0 ? { ...t, text: `${advance.instruction} (${soakGrams(needed)} g)` } : t;
  });
}
