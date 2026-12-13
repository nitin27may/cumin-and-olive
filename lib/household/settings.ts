import { z } from "zod";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "../locale";
import type { Paper } from "../export/schedule-url";

/** What a household chooses about dates and printing. */
export interface HouseholdSettings {
  timeZone: string;
  locale: Locale;
  paper: Paper;
}

/** As stored: null until the household (or its owner's browser) has said. */
export interface StoredHouseholdSettings {
  timeZone: string | null;
  locale: string | null;
  paperSize: string | null;
}

export function isTimeZone(zone: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; }
  catch { return false; }
}

const isLocale = (value: string | null | undefined): value is Locale => LOCALES.some((l) => l.id === value);
const isPaper = (value: string | null): value is Paper => value === "a4" || value === "letter";

/** Fills what has not been chosen. `timeZone` falls back to the instance's zone, which the server passes in. */
export function resolveSettings(stored: StoredHouseholdSettings | undefined, fallbackTimeZone: string): HouseholdSettings {
  return {
    timeZone: stored?.timeZone && isTimeZone(stored.timeZone) ? stored.timeZone : fallbackTimeZone,
    locale: isLocale(stored?.locale) ? stored.locale : DEFAULT_LOCALE,
    paper: stored && isPaper(stored.paperSize) ? stored.paperSize : "a4",
  };
}

export const HouseholdSettingsInput = z.object({
  timeZone: z.string().trim().min(1, "Enter a time zone.").max(100).refine(isTimeZone, "Use a time zone name such as America/Toronto."),
  locale: z.enum(LOCALES.map((l) => l.id) as [Locale, ...Locale[]], { error: "Choose a date style from the list." }),
  paper: z.enum(["a4", "letter"], { error: "Choose Letter or A4." }),
});

/** Regions where Letter is what is in the printer. Everywhere else is A4. */
const LETTER_REGIONS = new Set(["US", "CA", "MX", "PH", "CO", "CL", "VE", "PR"]);

/** What to start a household with, from the browser of the person who runs it. */
export function browserDefaults(language: string, timeZone: string): { timeZone: string | null; locale: Locale; paper: Paper } {
  const region = /^[a-z]{2,3}(?:-[A-Za-z]{4})?-([A-Z]{2})\b/.exec(language)?.[1];
  return {
    timeZone: timeZone.length <= 100 && isTimeZone(timeZone) ? timeZone : null,
    locale: LOCALES.find((l) => region && l.id === `en-${region}`)?.id ?? DEFAULT_LOCALE,
    paper: region && LETTER_REGIONS.has(region) ? "letter" : "a4",
  };
}
