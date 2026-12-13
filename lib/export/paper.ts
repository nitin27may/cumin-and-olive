/** Paper sizes the exports can be printed on. Sizes are PDF points, portrait. */

export const PAPERS = {
  A4: { width: 595.28, height: 841.89, xlsxPaperSize: 9 },
  LETTER: { width: 612, height: 792, xlsxPaperSize: 1 },
} as const;

export type Paper = keyof typeof PAPERS;
export const DEFAULT_PAPER: Paper = "A4";

/** `?paper=a4|letter`. Missing is the default; anything else is undefined so routes can refuse it. */
export function parsePaper(value: string | null): Paper | undefined {
  if (value === null) return DEFAULT_PAPER;
  const upper = value.toUpperCase();
  return upper === "A4" || upper === "LETTER" ? upper : undefined;
}
