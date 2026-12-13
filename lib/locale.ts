/**
 * Dates and numbers as people read them. Pure and safe in the browser. Machine formats (the YYYY-MM-DD calendar date and
 * 24-hour clock of a time zone) are not here: they must not follow anyone's locale.
 */

/** The locales a household can choose. The app is written in English, so all of them are English. */
export const LOCALES = [
  { id: "en-CA", label: "English (Canada)" },
  { id: "en-US", label: "English (United States)" },
  { id: "en-GB", label: "English (United Kingdom)" },
  { id: "en-IN", label: "English (India)" },
  { id: "en-AU", label: "English (Australia)" },
] as const;
export type Locale = (typeof LOCALES)[number]["id"];
export const DEFAULT_LOCALE: Locale = "en-CA";

/** A calendar date (YYYY-MM-DD). It names a day rather than a moment, so no time zone moves it. */
export function formatDate(iso: string, options: Intl.DateTimeFormatOptions, locale: Locale = DEFAULT_LOCALE): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: "UTC" });
}

/** Amounts read the same in every locale offered above, so they do not follow the household's choice. */
export function formatNumber(n: number, maximumFractionDigits = 1, minimumFractionDigits = 0): string {
  return n.toLocaleString(DEFAULT_LOCALE, { minimumFractionDigits, maximumFractionDigits });
}
