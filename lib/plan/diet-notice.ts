import { applyDietChange, DIET_LABEL, dietFlagsOf, planDiet } from "../planner/diet";
import type { DietFlag } from "../planner/diet";

export interface DietPerson {
  name: string;
  diet?: readonly DietFlag[] | undefined;
  /** False when this member may not change that person's profile, so nothing is written to it. */
  editable?: boolean | undefined;
}

const listed = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");
const titles = (flags: readonly DietFlag[]) => listed(flags.map((flag) => DIET_LABEL[flag].title));

/**
 * What generating the plan will write to meal profiles, one sentence per kind of change. It follows `createPlan`, which
 * saves the switches chosen in the wizard to every selected profile this member may edit. `chosen` is null until a
 * switch is touched.
 */
export function dietProfileNotes(chosen: readonly DietFlag[] | null, eating: readonly DietPerson[]): string[] {
  if (!chosen) return [];
  const before = planDiet(eating.map((person) => ({ diet: dietFlagsOf(person.diet ?? []) })));
  const after = new Set(chosen);
  const groups = new Map<string, { verb: "saved to" | "removed from"; what: string; names: string[] }>();
  for (const person of eating) {
    if (person.editable === false) continue;
    const own = dietFlagsOf(person.diet ?? []);
    const next = new Set(applyDietChange(person.diet ?? [], before, after));
    const changes = [
      ["saved to", [...next].filter((flag) => !own.has(flag))],
      ["removed from", [...own].filter((flag) => !next.has(flag))],
    ] as const;
    for (const [verb, flags] of changes) {
      if (!flags.length) continue;
      const what = titles(flags);
      const group = groups.get(`${verb}|${what}`) ?? { verb, what, names: [] };
      group.names.push(person.name);
      groups.set(`${verb}|${what}`, group);
    }
  }
  return [...groups.values()].map(({ verb, what, names }) => `${what} will be ${verb} ${listed(names.map((n) => `${n}'s`))} ${names.length > 1 ? "profiles" : "profile"}.`);
}

/** The standing explanation on the Diet card, said before anything is switched. */
export function dietScopeText(eating: readonly DietPerson[]): string {
  const editable = eating.filter((person) => person.editable !== false).map((person) => `${person.name}'s`);
  const scope = eating.length > 1 ? "One pot feeds everyone, so a switch applies to the whole plan." : "Only recipes that fit are planned or offered as swaps.";
  if (!editable.length) return scope;
  return `${scope} A change here is saved to ${listed(editable)} ${editable.length > 1 ? "profiles" : "profile"} when you generate the plan, and applies to other plans too.`;
}
