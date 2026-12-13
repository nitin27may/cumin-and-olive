import { ProteinBar } from "@/components/ui";
import { showRoutineLine } from "@/lib/routines/schedule";

export interface PersonBar {
  id: number;
  name: string;
  proteinG: number;
  targetG: number;
  /** Why the day is not judged against the target, such as a skipped meal. */
  note?: string | undefined;
  /** Energy planned for the day, and whether that is meaningfully under what this person needs. */
  kcal?: number;
  lowEnergy?: boolean;
  /** What the person's routines add that day, shown as its own muted line. Never part of the bar. */
  routines?: { proteinG: number; kcal: number } | null;
}

/** Planned protein for the focus day, one compact bar per person, side by side when more than one eats. */
export function ProteinBars({ people, caption }: { people: PersonBar[]; caption: string }) {
  if (people.length === 0) return null;
  return (
    <div>
      <p className="mb-2 text-sm text-muted">{caption}</p>
      <div className={`grid gap-x-6 gap-y-3 ${people.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {people.map((p) => (
          <div key={p.id}>
            <ProteinBar value={p.proteinG} target={p.targetG} label={p.name} note={p.note} />
            {p.kcal ? <p className="mt-1 text-sm text-muted tabular-nums">About {Math.round(p.kcal)} kcal{p.lowEnergy ? <span className="font-semibold text-warn">, low for this day. Add a snack.</span> : null}</p> : null}
            {showRoutineLine(p.routines) && p.routines ? (
              <p className="mt-1 text-sm text-muted">Routines add about {Math.round(p.routines.proteinG)} g protein and {Math.round(p.routines.kcal)} kcal.</p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
