"use client";

import { useId, useState } from "react";
import { scheduleUrl, type Paper } from "@/lib/export/schedule-url";
import { Select } from "@/components/ui";

const link = "inline-flex min-h-11 items-center justify-center rounded-control px-4 text-base font-semibold lg:pointer-fine:min-h-10 lg:text-[0.95rem]";

/** Opens the fridge sheet in a new tab so a phone shows it in its PDF viewer. */
export function FridgeSchedule({ planId, people, week, paper }: { planId: number; people: { id: number; name: string }[]; week: number | null; paper: Paper }) {
  const selectId = useId();
  const [person, setPerson] = useState<number | null>(null);
  const range = { week, paper };
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Fridge schedule</h3>
      {people.length > 1 ? (
        <div>
          <label htmlFor={selectId} className="mb-1 block text-sm text-muted">Show portions for</label>
          <Select id={selectId} value={person ?? ""} onChange={(e) => setPerson(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <a href={scheduleUrl(planId, person, false, range)} target="_blank" rel="noopener" className={`${link} border border-line bg-surface text-fg hover:bg-surface2`}>Print schedule</a>
        <a href={scheduleUrl(planId, person, true, range)} className={`${link} border border-line bg-surface text-fg hover:bg-surface2`}>Download PDF</a>
      </div>
      <p className="text-sm text-muted">One landscape page per week. Print at 100% scale.</p>
    </div>
  );
}
