"use client";

import type { PlanProps, PlanSlotView } from "@/components/PlanClient";
import { SLOT_LABEL } from "@/lib/format";
import { cellNumbers, energyShortKcal, notCounted } from "@/lib/plan/meal-amounts";

export const SKIP_LABEL = { skipped: "Skipped", out: "Eating out" } as const;

type Props = Pick<PlanProps, "dates" | "slots" | "days" | "people"> & {
  columns: readonly string[];
  onOpen: (slot: PlanSlotView) => void;
  onDay: (index: number) => void;
};

/**
 * Seven days at a glance, every meal one tap from swap, portions, lock and skip. A grid on wide screens, a stack of day
 * cards on narrow ones. Longer plans are split into weeks. A meal time may hold more than one entry.
 */
export function WeekView({ dates, slots, days, people, columns, onOpen, onDay }: Props) {
  const weeks = Array.from({ length: Math.ceil(dates.length / 7) }, (_, w) => dates.slice(w * 7, w * 7 + 7));
  const at = (date: string, slot: string) => slots.filter((s) => s.date === date && s.slot === slot);

  // A day with a meal left out on purpose is not short of anything.
  const lowEnergy = (date: string, personId: number) => !slots.some((s) => s.date === date && s.skip)
    && energyShortKcal(days.find((d) => d.date === date && d.personId === personId)) > 0;

  const leftOut = (date: string) => slots.filter((s) => s.date === date && s.skip).length;
  const protein = (date: string) => (
    <ul className="text-xs font-normal text-muted tabular-nums">
      {people.map((person) => {
        const day = days.find((d) => d.date === date && d.personId === person.id);
        return (
          <li key={person.id} className="[overflow-wrap:anywhere]">
            {people.length > 1 ? `${person.name}: ` : ""}{Math.round(day?.proteinG ?? 0)} of {Math.round(person.target)} g protein, {Math.round(day?.kcal ?? 0)} kcal
            {lowEnergy(date, person.id) ? <span className="font-semibold text-warn"> · low energy</span> : null}
          </li>
        );
      })}
      {leftOut(date) ? <li>{notCounted(leftOut(date))}</li> : null}
    </ul>
  );

  const meal = (s: PlanSlotView, longDate: string, withSlot: boolean) => {
    const tags = [s.skip ? SKIP_LABEL[s.skip] : null, s.locked ? "Locked" : null, s.leftover ? "Leftover" : null].filter(Boolean);
    const numbers = s.skip ? null : cellNumbers(s, people);
    return (
      // The button is named by its own text, so voice control finds it by what it says; the rest is for screen readers.
      <button key={s.id} type="button" data-print="keep" onClick={() => onOpen(s)}
        className={`flex min-h-11 w-full items-start gap-3 rounded-control border px-2.5 py-2 text-left hover:bg-surface2 ${s.locked ? "border-primary/60" : "border-line"}`}>
        {withSlot ? <span className="w-20 shrink-0 text-sm font-semibold text-primary">{SLOT_LABEL[s.slot]}</span> : <span className="sr-only">{SLOT_LABEL[s.slot]} </span>}
        <span className="min-w-0 flex-1">
          <span className={`block text-sm font-semibold leading-snug [overflow-wrap:anywhere] ${s.skip ? "text-muted line-through" : ""}`}>{s.recipeName}</span>
          {s.sides?.length ? <span data-testid="sides" className={`block text-xs text-muted [overflow-wrap:anywhere] ${s.skip ? "line-through" : ""}`}>with {s.sides.map((side) => side.name).join(", ")}</span> : null}
          {numbers ? <span data-testid="meal-numbers" className="block text-xs text-muted tabular-nums">{numbers}</span> : null}
          {s.offDiet ? <span className="block text-xs font-semibold text-bad">Not in your diet</span> : null}
          {tags.length ? <span className="block text-xs font-medium text-muted">{tags.join(" · ")}</span> : null}
          <span className="sr-only">, {longDate}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-6 px-4 pt-4" data-testid="week">
      {weeks.map((week, w) => (
        <section key={week[0]!.iso} aria-label={weeks.length > 1 ? `Week ${w + 1}` : "Week"}>
          {weeks.length > 1 ? <h2 className="mb-2 text-lg font-semibold">Week {w + 1}</h2> : null}

          <div className="hidden overflow-x-auto rounded-card border border-line bg-surface lg:block">
            <table className="w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className="bg-surface2">
                  <th className="w-40 p-2 text-left font-semibold">Day</th>
                  {columns.map((m) => <th key={m} className="p-2 text-left font-semibold">{SLOT_LABEL[m]}</th>)}
                </tr>
              </thead>
              <tbody>
                {week.map((d) => (
                  <tr key={d.iso} className="border-t border-line align-top">
                    <th scope="row" className="p-2 text-left">
                      <button type="button" data-print="keep" className="min-h-11 text-left font-semibold text-primary underline-offset-2 hover:underline" onClick={() => onDay(dates.indexOf(d))}>{d.short} {d.dayNum}</button>
                      {protein(d.iso)}
                    </th>
                    {columns.map((m) => (
                      <td key={m} className="space-y-1.5 p-1.5">
                        {at(d.iso, m).map((s) => meal(s, d.long, false))}
                        {at(d.iso, m).length === 0 ? <span className="block p-1.5 text-muted">None</span> : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul data-print="days" className="space-y-3 lg:hidden">
            {week.map((d) => (
              <li key={d.iso} className="rounded-card border border-line bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <h3 className="text-base font-semibold"><button type="button" data-print="keep" className="min-h-11 text-primary underline-offset-2 hover:underline" onClick={() => onDay(dates.indexOf(d))}>{d.long}</button></h3>
                  {protein(d.iso)}
                </div>
                <div className="mt-1 space-y-1.5">
                  {columns.flatMap((m) => at(d.iso, m).map((s) => meal(s, d.long, true)))}
                  {columns.every((m) => at(d.iso, m).length === 0) ? <p className="text-sm text-muted">No meals this day.</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
