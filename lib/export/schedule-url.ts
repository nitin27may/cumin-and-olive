/**
 * Links to the plan downloads. Parameters left at their default are left out. A paper size is always sent when known:
 * the server's default is the household's, which may not be what this device picked.
 */
export type Paper = "a4" | "letter";

/** The week pack's sections, in the order the PDF prints them. */
export const PACK_SECTIONS = [
  { id: "week", label: "Week grid" },
  { id: "shopping", label: "Groceries" },
  { id: "prep", label: "Prep plan" },
  { id: "recipes", label: "Recipe cards" },
  { id: "nutrition", label: "Nutrition" },
] as const;
export type PackSection = (typeof PACK_SECTIONS)[number]["id"];

interface Range {
  /** 1-based week of the plan; null or missing is the whole plan. */
  week?: number | null;
  paper?: Paper;
}

function withQuery(path: string, entries: [string, string | null | false | undefined][]): string {
  const q = new URLSearchParams(entries.filter((e): e is [string, string] => typeof e[1] === "string"));
  const query = q.toString();
  return query ? `${path}?${query}` : path;
}

/** Link to the fridge sheet PDF. `personId` null prints for everyone. */
export function scheduleUrl(planId: number, personId: number | null, download = false, { week, paper }: Range = {}): string {
  return withQuery(`/api/plan/${planId}/schedule`, [
    ["person", personId === null ? null : String(personId)],
    ["week", week ? String(week) : null],
    ["paper", paper],
    ["download", download && "1"],
  ]);
}

export function weekPackUrl(planId: number, { week, paper, sections, toBuyOnly = false }: Range & { sections?: readonly PackSection[]; toBuyOnly?: boolean } = {}): string {
  const all = !sections || sections.length === PACK_SECTIONS.length;
  return withQuery(`/api/plan/${planId}/export`, [
    ["format", "pdf"],
    ["week", week ? String(week) : null],
    ["paper", paper],
    ["sections", !all && PACK_SECTIONS.filter((s) => sections.includes(s.id)).map((s) => s.id).join(",")],
    ["tobuy", toBuyOnly && "1"],
  ]);
}

/** The workbook always holds the whole plan. */
export function workbookUrl(planId: number, paper?: Paper): string {
  return withQuery(`/api/plan/${planId}/export`, [["format", "xlsx"], ["paper", paper]]);
}
