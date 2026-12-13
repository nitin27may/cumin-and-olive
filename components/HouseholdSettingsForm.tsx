"use client";

import { useState, useTransition } from "react";
import { updateHouseholdSettings } from "@/app/actions";
import { Banner, Button, Field, Input, Select } from "@/components/ui";
import { LOCALES } from "@/lib/locale";
import type { HouseholdSettings } from "@/lib/household/settings";

/** Time zone, date style and paper for the whole household. Only its owner can change them. */
export function HouseholdSettingsForm({ settings, timeZones, canEdit }: { settings: HouseholdSettings; timeZones: string[]; canEdit: boolean }) {
  const [value, setValue] = useState(settings);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<HouseholdSettings>) => { setResult(null); setValue({ ...value, ...patch }); };

  return (
    <form className="mt-3 space-y-3" onSubmit={(event) => {
      event.preventDefault();
      start(async () => {
        const saved = await updateHouseholdSettings(value);
        setResult(saved.ok ? { ok: true, text: "Saved." } : { ok: false, text: saved.error });
      });
    }}>
      <fieldset disabled={!canEdit} className="grid gap-3 md:grid-cols-3">
        <Field label="Time zone" htmlFor="household-time-zone">
          <Input id="household-time-zone" list="household-time-zones" value={value.timeZone} onChange={(e) => set({ timeZone: e.target.value })}
            autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <datalist id="household-time-zones">{timeZones.map((zone) => <option key={zone} value={zone} />)}</datalist>
        </Field>
        <Field label="Date style" htmlFor="household-locale">
          <Select id="household-locale" value={value.locale} onChange={(e) => set({ locale: e.target.value as HouseholdSettings["locale"] })}>
            {LOCALES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </Select>
        </Field>
        <Field label="Paper size" htmlFor="household-paper">
          <Select id="household-paper" value={value.paper} onChange={(e) => set({ paper: e.target.value === "letter" ? "letter" : "a4" })}>
            <option value="letter">Letter</option>
            <option value="a4">A4</option>
          </Select>
        </Field>
      </fieldset>
      {canEdit ? <Button type="submit" variant="secondary" loading={pending}>Save household settings</Button> : null}
      {result ? <Banner tone={result.ok ? "ok" : "bad"}>{result.text}</Banner> : null}
    </form>
  );
}
