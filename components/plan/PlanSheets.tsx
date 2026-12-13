"use client";

import Link from "next/link";
import { useState } from "react";
import { renamePlan, repeatPlan } from "@/app/actions";
import { FridgeSchedule } from "@/components/FridgeSchedule";
import { Sheet } from "@/components/Sheet";
import { Banner, Button, Field, Input } from "@/components/ui";

const row = "flex min-h-12 items-center justify-between gap-3 rounded-control border border-line px-3 text-base font-semibold hover:bg-surface2";

/** Every way to take a plan off the screen, in one place. */
export function ShareSheet({ open, onClose, planId, people }: { open: boolean; onClose: () => void; planId: number; people: { id: number; name: string }[] }) {
  return (
    <Sheet open={open} onClose={onClose} title="Print or share">
      <div className="space-y-3 p-4">
        <FridgeSchedule planId={planId} people={people} />
        <div className="space-y-2 border-t border-line pt-3">
          <a className={row} href={`/api/plan/${planId}/export?format=pdf`}>Full report (PDF)<span className="text-sm font-normal text-muted">Meals and nutrition</span></a>
          <a className={row} href={`/api/plan/${planId}/export?format=xlsx`}>Excel workbook<span className="text-sm font-normal text-muted">Every meal and groceries</span></a>
          <Link className={row} href={`/plan/${planId}/prep`}>Prep guide<span className="text-sm font-normal text-muted">What to cook when</span></Link>
          <Link className={row} href={`/groceries?plan=${planId}`}>Grocery list<span className="text-sm font-normal text-muted">Copy or share it there</span></Link>
        </div>
      </div>
    </Sheet>
  );
}

export function RenameSheet({ open, onClose, planId, name, onSaved }: { open: boolean; onClose: () => void; planId: number; name: string | null; onSaved: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Name this plan">
      <RenameForm planId={planId} name={name} onDone={() => { onClose(); onSaved(); }} />
    </Sheet>
  );
}

// The forms mount with their sheet, so each opening starts from the saved values.
function RenameForm({ planId, name, onDone }: { planId: number; name: string | null; onDone: () => void }) {
  const [value, setValue] = useState(name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form className="space-y-3 p-4" onSubmit={(e) => {
      e.preventDefault();
      setSaving(true);
      void renamePlan(planId, value).then((r) => { setSaving(false); if (r.ok) onDone(); else setError(r.error); });
    }}>
      <Field label="Plan name" htmlFor="plan-name" hint="Leave empty to show the dates.">
        <Input id="plan-name" value={value} maxLength={60} autoComplete="off" onChange={(e) => setValue(e.target.value)} />
      </Field>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Button type="submit" className="w-full" loading={saving}>Save name</Button>
    </form>
  );
}

export function RepeatSheet({ open, onClose, planId, suggestedStart, onCopied }: { open: boolean; onClose: () => void; planId: number; suggestedStart: string; onCopied: (planId: number) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Repeat this plan">
      <RepeatForm planId={planId} suggestedStart={suggestedStart} onCopied={onCopied} />
    </Sheet>
  );
}

function RepeatForm({ planId, suggestedStart, onCopied }: { planId: number; suggestedStart: string; onCopied: (planId: number) => void }) {
  const [start, setStart] = useState(suggestedStart);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form className="space-y-3 p-4" onSubmit={(e) => {
      e.preventDefault();
      setSaving(true);
      void repeatPlan(planId, start).then((r) => { if (r.ok) onCopied(r.planId); else { setSaving(false); setError(r.error); } });
    }}>
      <p className="text-sm text-muted">The same meals, portions and routines on new dates. This plan stays as it is.</p>
      <Field label="First day" htmlFor="repeat-start">
        <Input id="repeat-start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
      </Field>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Button type="submit" className="w-full" loading={saving} disabled={!start}>Copy plan</Button>
    </form>
  );
}
