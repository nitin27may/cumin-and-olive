import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { renderPdf } from "./fonts";
import { DEFAULT_PAPER, PAPERS, type Paper } from "./paper";
import type { ScheduleEntry, ScheduleModel, ScheduleWeek } from "./schedule-model";
import { BRAND } from "../brand";

/**
 * The fridge sheet: one landscape page (A4 or Letter) per plan week, black on white, no colour needed. Text is as large
 * as the page allows. If seven days of long names do not fit, the font steps down to 9 pt, then names are cut with an
 * ellipsis. The week pack uses the same layout for its week grid.
 */

export const MARGIN = { left: 28, right: 28, top: 28, bottom: 36 };
const DAY_COL = 92;
const CELL_PAD_X = 5;
const CELL_PAD_Y = 3;
const LINE = 1.17;
/** Average Roboto glyph width as a share of the font size. Slightly generous so estimates err toward shrinking. */
const GLYPH = 0.56;
const INK = "#000000";
const BAND = "#eeeeee";
const HEAD = "#d4d4d4";

export interface FitLevel {
  fontSize: number;
  maxNameLines: number;
  maxPrepLines: number;
}

/** From largest to smallest. The last level always fits seven rows. Prep lines allow one line per night where possible. */
export const FIT_LEVELS: readonly FitLevel[] = [
  { fontSize: 13, maxNameLines: 3, maxPrepLines: 9 },
  { fontSize: 12, maxNameLines: 3, maxPrepLines: 9 },
  { fontSize: 11, maxNameLines: 3, maxPrepLines: 9 },
  { fontSize: 10, maxNameLines: 3, maxPrepLines: 9 },
  { fontSize: 9, maxNameLines: 3, maxPrepLines: 8 },
  { fontSize: 9, maxNameLines: 2, maxPrepLines: 6 },
  { fontSize: 9, maxNameLines: 1, maxPrepLines: 2 },
];

const PREP_FONT = 9;
const smallFont = (fs: number) => Math.max(9, fs - 2);
const contentWidth = (paper: Paper) => PAPERS[paper].height - MARGIN.left - MARGIN.right;
/** Landscape, so the page is as tall as the paper is wide. */
const available = (paper: Paper) => PAPERS[paper].width - MARGIN.top - MARGIN.bottom;
const slotWidth = (slots: number, paper: Paper) => (contentWidth(paper) - DAY_COL) / slots;
const charsPerLine = (width: number, fs: number) => Math.max(4, Math.floor((width - 2 * CELL_PAD_X) / (GLYPH * fs)));
const linesFor = (text: string, perLine: number) => Math.max(1, Math.ceil(text.length / perLine));

/** Cuts to `max` characters on a word boundary where possible, ending with an ellipsis. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

interface CellText {
  name: string;
  detail: string;
  sides: string;
}

function cellTexts(e: ScheduleEntry, level: FitLevel, width: number): CellText {
  const perLine = charsPerLine(width, level.fontSize);
  const full = e.leftover ? `Leftovers: ${e.name}` : e.name;
  const small = charsPerLine(width, smallFont(level.fontSize));
  return {
    name: clip(full, perLine * level.maxNameLines),
    detail: clip(e.detail, small * (level.maxNameLines > 1 ? 2 : 1)),
    sides: e.sides.length ? clip(`With ${e.sides.join(", ")}`, small * (level.maxNameLines > 1 ? 2 : 1)) : "",
  };
}

function cellHeight(entries: ScheduleEntry[] | undefined, level: FitLevel, width: number): number {
  const fs = level.fontSize;
  if (!entries?.length) return fs * LINE + 2 * CELL_PAD_Y;
  let h = 2 * CELL_PAD_Y;
  for (const e of entries) {
    const t = cellTexts(e, level, width);
    h += linesFor(t.name, charsPerLine(width, fs)) * fs * LINE;
    for (const text of [t.sides, t.detail]) if (text) h += linesFor(text, charsPerLine(width, smallFont(fs))) * smallFont(fs) * LINE;
  }
  return h;
}

export interface PrepLine {
  dayLabel: string;
  text: string;
}

/** Fits the prep nights, one per line (longer ones wrap), into `maxLines`. `left` counts the nights left out. */
export function fitPrep(week: ScheduleWeek, maxLines: number, paper: Paper = DEFAULT_PAPER): { lines: PrepLine[]; left: number } {
  const perLine = Math.floor(contentWidth(paper) / (GLYPH * PREP_FONT));
  const need = (p: PrepLine) => linesFor(`${p.dayLabel}: ${p.text}`, perLine);
  const total = week.prep.reduce((n, p) => n + need(p), 0);
  // When something has to go, one line is kept for saying so.
  const budget = total <= maxLines ? maxLines : Math.max(1, maxLines - 1);
  const lines: PrepLine[] = [];
  let used = 0;
  for (const p of week.prep) {
    if (used + need(p) > budget) {
      const room = (budget - used) * perLine - p.dayLabel.length - 2;
      if (lines.length === 0 && room > 30) lines.push({ dayLabel: p.dayLabel, text: clip(p.text, room) });
      break;
    }
    lines.push(p);
    used += need(p);
  }
  return { lines, left: week.prep.length - lines.length };
}

function prepHeight(week: ScheduleWeek, level: FitLevel, paper: Paper): number {
  if (week.prep.length === 0) return 0;
  const { lines, left } = fitPrep(week, level.maxPrepLines, paper);
  const perLine = Math.floor(contentWidth(paper) / (GLYPH * PREP_FONT));
  const count = lines.reduce((n, p) => n + linesFor(`${p.dayLabel}: ${p.text}`, perLine), 0) + (left > 0 ? 1 : 0);
  return 8 + 13 + count * PREP_FONT * LINE + 4;
}

const TITLE_BLOCK = 22 * LINE + 10;

/** Estimated height of a week at a level. Used to start near the right level; the real page count has the last word. */
export function estimateHeight(model: ScheduleModel, week: ScheduleWeek, level: FitLevel, paper: Paper = DEFAULT_PAPER): number {
  const w = slotWidth(model.slots.length, paper);
  const head = level.fontSize * LINE + 2 * CELL_PAD_Y + 2;
  const rows = week.days.reduce((sum, d) => {
    const cells = Math.max(...model.slots.map((s) => cellHeight(d.cells[s], level, w)));
    const dayCell = level.fontSize * LINE + smallFont(level.fontSize) * LINE + 2 * CELL_PAD_Y;
    return sum + Math.max(cells, dayCell) + 1;
  }, 0);
  return TITLE_BLOCK + head + rows + prepHeight(week, level, paper);
}

function entryContent(e: ScheduleEntry, level: FitLevel, width: number, last: boolean): Content {
  const t = cellTexts(e, level, width);
  const stack: Content[] = [{ text: t.name, fontSize: level.fontSize, bold: !e.leftover, italics: e.leftover, color: INK }];
  if (t.sides) stack.push({ text: t.sides, fontSize: smallFont(level.fontSize), color: INK });
  if (t.detail) stack.push({ text: t.detail, fontSize: smallFont(level.fontSize), color: INK });
  return { stack, margin: [0, 0, 0, last ? 0 : 2] };
}

export interface GridOptions {
  paper: Paper;
  /** Where to find the nights that did not fit. */
  moreAt: string;
}

function weekContent(model: ScheduleModel, week: ScheduleWeek, level: FitLevel, first: boolean, total: number, { paper, moreAt }: GridOptions): Content[] {
  const fs = level.fontSize;
  const w = slotWidth(model.slots.length, paper);
  const th = (text: string): TableCell => ({ text, bold: true, fontSize: fs, color: INK, fillColor: HEAD, margin: [CELL_PAD_X, CELL_PAD_Y, CELL_PAD_X, CELL_PAD_Y] });
  const body: TableCell[][] = [[th("Day"), ...model.slots.map(th)]];
  week.days.forEach((d, i) => {
    const fill = i % 2 === 1 ? BAND : undefined;
    const row: TableCell[] = [
      { stack: [{ text: d.weekday, bold: true, fontSize: fs }, { text: d.dateLabel, fontSize: smallFont(fs) }], fillColor: fill, color: INK, margin: [CELL_PAD_X, CELL_PAD_Y, CELL_PAD_X, CELL_PAD_Y] },
    ];
    for (const slot of model.slots) {
      const entries = d.cells[slot];
      row.push(
        entries?.length
          ? { stack: entries.map((e, k) => entryContent(e, level, w, k === entries.length - 1)), fillColor: fill, margin: [CELL_PAD_X, CELL_PAD_Y, CELL_PAD_X, CELL_PAD_Y] }
          : { text: "-", fontSize: fs, color: INK, fillColor: fill, margin: [CELL_PAD_X, CELL_PAD_Y, CELL_PAD_X, CELL_PAD_Y] },
      );
    }
    body.push(row);
  });

  const out: Content[] = [
    {
      columns: [
        { text: week.title, fontSize: 22, bold: true, color: INK, width: "*" },
        { text: [{ text: `${model.audience}\n`, bold: true }, { text: total > 1 ? `Week ${week.n} of ${total}` : BRAND.name }], fontSize: 10, alignment: "right", color: INK, width: 230 },
      ],
      columnGap: 10,
      margin: [0, 0, 0, 8],
      ...(first ? {} : { pageBreak: "before" as const }),
    },
    {
      table: { headerRows: 1, widths: [DAY_COL, ...model.slots.map(() => "*" as const)], dontBreakRows: true, body },
      layout: {
        hLineWidth: () => 0.9,
        vLineWidth: () => 0.9,
        hLineColor: () => INK,
        vLineColor: () => INK,
        paddingLeft: () => 0,
        paddingRight: () => 0,
        paddingTop: () => 0,
        paddingBottom: () => 0,
      },
    },
  ];
  if (week.prep.length > 0) {
    const { lines, left } = fitPrep(week, level.maxPrepLines, paper);
    out.push({
      margin: [0, 8, 0, 0],
      stack: [
        { text: "Prep ahead", bold: true, fontSize: 10 },
        ...lines.map((p, i): Content => ({ text: [{ text: `${p.dayLabel}: `, bold: true }, { text: p.text }], fontSize: PREP_FONT, color: INK, margin: [0, i === 0 ? 2 : 0, 0, 0] })),
        ...(left > 0 ? [{ text: `+${left} more ${left === 1 ? "night" : "nights"} ${moreAt}`, italics: true, fontSize: PREP_FONT, color: INK }] : []),
      ],
    });
  }
  return out;
}

/** The week grid pages, for the fridge sheet and the first section of the week pack. */
export function gridContent(model: ScheduleModel, level: FitLevel, options: GridOptions): Content[] {
  return model.weeks.flatMap((w, i) => weekContent(model, w, level, i === 0, model.weeks.length, options));
}

export function scheduleDefinition(model: ScheduleModel, level: FitLevel, paper: Paper = DEFAULT_PAPER): TDocumentDefinitions {
  return {
    pageSize: paper,
    pageOrientation: "landscape",
    pageMargins: [MARGIN.left, MARGIN.top, MARGIN.right, MARGIN.bottom],
    defaultStyle: { font: "Roboto", fontSize: level.fontSize, color: INK },
    info: { title: model.weeks.length === 1 ? model.weeks[0]!.title : "Weekly meal schedule", creator: BRAND.name },
    footer: () => ({ text: `Generated ${model.generatedOn}. ${BRAND.name}`, alignment: "right", fontSize: 9, color: INK, margin: [0, 8, MARGIN.right, 0] }),
    content: gridContent(model, level, { paper, moreAt: "in the app" }),
  };
}

/** Counts page objects in PDF bytes. pdfkit writes each page as `/Type /Page`, the page tree as `/Type /Pages`. */
export function countPdfPages(pdf: Uint8Array): number {
  return (Buffer.from(pdf).toString("latin1").match(/\/Type \/Page(?![A-Za-z])/g) ?? []).length;
}

/** The largest level at which every week prints on one page, with the sheet built at that level. */
export async function fitSchedule(model: ScheduleModel, paper: Paper = DEFAULT_PAPER): Promise<{ level: FitLevel; pdf: Buffer }> {
  const firstFit = (w: ScheduleWeek) => {
    const i = FIT_LEVELS.findIndex((l) => estimateHeight(model, w, l, paper) <= available(paper));
    return i === -1 ? FIT_LEVELS.length - 1 : i;
  };
  // Start at the largest level where every week is estimated to fit, then trust the real page count.
  let start = Math.max(...model.weeks.map(firstFit));
  for (;;) {
    const level = FIT_LEVELS[start]!;
    const pdf = await renderPdf(scheduleDefinition(model, level, paper));
    if (countPdfPages(pdf) <= model.weeks.length || start === FIT_LEVELS.length - 1) return { level, pdf };
    start++;
  }
}

export async function buildSchedulePdf(model: ScheduleModel, paper: Paper = DEFAULT_PAPER): Promise<Buffer> {
  return (await fitSchedule(model, paper)).pdf;
}
