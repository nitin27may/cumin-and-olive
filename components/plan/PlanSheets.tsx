"use client";

import Link from "next/link";
import { useState } from "react";
import { renamePlan, repeatPlan } from "@/app/actions";
import { FridgeSchedule } from "@/components/FridgeSchedule";
import { Sheet } from "@/components/Sheet";
import { SharePdf, ShareWeekText } from "@/components/plan/ShareControls";
import { Banner, Button, Field, Input, Select } from "@/components/ui";
import type { PlanExport } from "@/lib/export/model";
import { PACK_SECTIONS, weekPackUrl, workbookUrl, type PackSection } from "@/lib/export/schedule-url";
import { usePaper } from "@/lib/hooks/use-paper";
import { weekShareText } from "@/lib/plan/share-text";

const row = "flex min-h-12 items-center justify-between gap-3 rounded-control border border-line px-3 text-base font-semibold hover:bg-surface2";

const check = "flex min-h-11 items-center gap-2 text-base";

/** Every way to take a plan off the screen, in one place. */
interface ShareProps {
  planId: number;
  /** The household's name for the plan, if it has one. */
  name: string | null;
  people: { id: number; name: string }[];
  weeks: number;
  /** Null while it is being fetched. Only the text of the week is built from it; the downloads do not wait. */
  plan: PlanExport | null;
  planFailed: boolean;
  onRetry: () => void;
}

export function ShareSheet({ open, onClose, ...props }: ShareProps & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Print or share">
      <ShareOptions {...props} />
    </Sheet>
  );
}

function ShareOptions({ planId, name, people, weeks, plan, planFailed, onRetry }: ShareProps) {
  const [paper, setPaper] = usePaper();
  const [week, setWeek] = useState<number | null>(null);
  const [sections, setSections] = useState<PackSection[]>(PACK_SECTIONS.map((s) => s.id));
  const [toBuyOnly, setToBuyOnly] = useState(false);
  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paper" htmlFor="share-paper">
          <Select id="share-paper" value={paper} onChange={(e) => setPaper(e.target.value === "letter" ? "letter" : "a4")}>
            <option value="a4">A4</option>
            <option value="letter">Letter</option>
          </Select>
        </Field>
        {weeks > 1 ? (
          <Field label="Weeks" htmlFor="share-week">
            <Select id="share-week" value={week ?? ""} onChange={(e) => setWeek(e.target.value === "" ? null : Number(e.target.value))}>
              <option value="">Whole plan</option>
              {Array.from({ length: weeks }, (_, i) => <option key={i + 1} value={i + 1}>Week {i + 1}</option>)}
            </Select>
          </Field>
        ) : null}
      </div>
      <p className="mt-1! text-sm text-muted">Paper size follows your household until you pick one on this device.</p>
      <fieldset className="space-y-2 border-t border-line pt-3">
        <legend className="float-left w-full text-sm font-semibold">Week pack</legend>
        <div className="clear-both grid grid-cols-2 gap-x-3">
          {PACK_SECTIONS.map((section) => (
            <label key={section.id} className={check}>
              <input type="checkbox" className="size-5 accent-primary" checked={sections.includes(section.id)}
                onChange={(e) => setSections((have) => (e.target.checked ? [...have, section.id] : have.filter((id) => id !== section.id)))} />
              {section.label}
            </label>
          ))}
        </div>
        <label className={check}>
          <input type="checkbox" className="size-5 accent-primary" checked={toBuyOnly} onChange={(e) => setToBuyOnly(e.target.checked)} />
          Leave out what is ticked on the grocery list
        </label>
        {sections.length ? (
          <a className="inline-flex min-h-11 w-full items-center justify-center rounded-control bg-primary px-4 text-base font-semibold text-primaryfg hover:opacity-90"
            href={weekPackUrl(planId, { week, paper, sections, toBuyOnly })}>Download week pack (PDF)</a>
        ) : (
          <Button className="w-full" disabled>Choose a section to download</Button>
        )}
        {sections.length ? <SharePdf url={weekPackUrl(planId, { week, paper, sections, toBuyOnly })} /> : null}
      </fieldset>
      <div className="border-t border-line pt-3">
        {plan ? <ShareWeekText text={weekShareText(plan, { name, week })} />
        : planFailed ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-bad" role="alert">The week could not be loaded.<Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button></p>
        ) : <p className="text-sm text-muted" role="status">Loading the week to share...</p>}
      </div>
      <div className="border-t border-line pt-3">
        <FridgeSchedule planId={planId} people={people} week={week} paper={paper} />
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <a className={row} href={workbookUrl(planId, paper)}>Excel workbook<span className="text-sm font-normal text-muted">Whole plan</span></a>
        <Link className={row} href={`/plan/${planId}/prep`}>Prep guide<span className="text-sm font-normal text-muted">What to cook when</span></Link>
        <Link className={row} href={`/groceries?plan=${planId}`}>Groceries<span className="text-sm font-normal text-muted">Copy or share it there</span></Link>
      </div>
    </div>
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
