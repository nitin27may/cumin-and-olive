import type { Content, ContentColumns, ContentText, CustomTableLayout, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { renderPdf } from "./fonts";
import { DEFAULT_PAPER, PAPERS, type Paper } from "./paper";
import type { NutrientKey, Nutrients } from "./model";
import { fitSchedule, gridContent, MARGIN } from "./schedule-pdf";
import { duration, SECTIONS, type PrepDayPlan, type RecipeCard, type Section, type ShoppingWeek, type WeekPack } from "./week-pack-model";

/**
 * The week pack: the week on one landscape page, then portrait pages to shop and cook from (shopping list, prep plan,
 * recipe cards), and the nutrition tables as a landscape appendix. Black and grey only where it matters, so it prints
 * on any printer.
 */

const TEAL = "#0f6b7a";
const SOFT = "#dcf0f3";
const MUTED = "#4a5a63";
const RULE = "#9aa7ad";

export interface PdfOptions {
  paper?: Paper;
  sections?: readonly Section[];
}

type Orientation = "portrait" | "landscape";

const contentWidth = (paper: Paper, orientation: Orientation) => (orientation === "portrait" ? PAPERS[paper].width : PAPERS[paper].height) - MARGIN.left - MARGIN.right;

const heading = (text: string, sub = ""): Content => ({
  stack: [
    { text, fontSize: 17, bold: true, color: TEAL },
    ...(sub ? [{ text: sub, fontSize: 10, color: MUTED }] : []),
  ],
  margin: [0, 0, 0, 10],
});

const rule = (width: number): Content => ({ canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 6, 0, 8] });

/** A real box to tick with a pen, already ticked when the app says so. */
const box = (done = false): Content =>
  ({
  canvas: [
    { type: "rect", x: 0, y: 1.5, w: 8, h: 8, lineWidth: 0.8, lineColor: "#000000" },
    ...(done ? [{ type: "polyline" as const, points: [{ x: 1.5, y: 5.5 }, { x: 3.5, y: 8 }, { x: 7, y: 3 }], lineWidth: 1.2, lineColor: "#000000" }] : []),
  ],
  width: 12,
} as Content);

const ticked = (body: ContentText, done = false, margin: [number, number, number, number] = [0, 0, 0, 2]): Content => ({
  columns: [box(done), { ...body, width: "*" }],
  columnGap: 2,
  margin,
});

// ---------- Shopping ----------

/** Shopping rows are set close, so a week with a full cupboard list still tends to fit one Letter page. */
const ROW: [number, number, number, number] = [0, 0, 0, 1];

interface Block {
  lines: number;
  content: Content;
}

function shoppingBlocks(week: ShoppingWeek): Block[] {
  const block = (title: string, items: Content[], lines: number): Block => {
    const stack: Content[] = [{ text: title, bold: true, fontSize: 11, color: TEAL, margin: [0, 0, 0, 3] }, ...items];
    return { lines: lines + 2, content: { stack, unbreakable: items.length <= 22, margin: [0, 0, 0, 6] } };
  };
  const blocks = week.aisles.map((a) =>
    block(
      a.aisle,
      a.items.map((i) => ticked({ text: [{ text: i.amount, bold: true }, ...(i.name ? [{ text: `  ${i.name}` }] : []), ...(i.detail ? [{ text: ` (${i.detail})`, color: MUTED, fontSize: 8.5 }] : [])], fontSize: 10 }, i.done, ROW)),
      a.items.reduce((n, i) => n + (i.amount.length + i.name.length + i.detail.length > 46 ? 2 : 1), 0),
    ),
  );
  if (week.extra.length) blocks.push(block("Also on your list", week.extra.map((e) => ticked({ text: e.text, fontSize: 10 }, e.done, ROW)), week.extra.length));
  return blocks;
}

/**
 * Staples go across the foot of the list in three columns. Stacked under an aisle column they ran a line or two onto a
 * page of their own; this block is short, and moves as one piece when it does not fit.
 */
function pantryContent(pantry: ShoppingWeek["pantry"]): Content {
  const per = Math.ceil(pantry.length / 3);
  const column = (k: number) => ({
    width: "*",
    stack: pantry.slice(k * per, (k + 1) * per).map((p) => ticked({ text: [{ text: p.name }, ...(p.need ? [{ text: ` (${p.need})`, color: MUTED }] : [])], fontSize: 9.5 }, p.done, ROW)),
  });
  return {
    unbreakable: true,
    stack: [
      { text: "Check you have", bold: true, fontSize: 11, color: TEAL, margin: [0, 0, 0, 3] },
      { columns: [column(0), column(1), column(2)], columnGap: 12 },
    ],
  };
}

/** Two columns of about the same length, each aisle kept in one piece and in order. */
function twoColumns(blocks: Block[]): Content {
  const total = blocks.reduce((n, b) => n + b.lines, 0);
  let split = 0;
  let used = 0;
  while (split < blocks.length && Math.abs(total - 2 * (used + blocks[split]!.lines)) <= Math.abs(total - 2 * used)) used += blocks[split++]!.lines;
  return { columns: [{ width: "*", stack: blocks.slice(0, split).map((b) => b.content) }, { width: "*", stack: blocks.slice(split).map((b) => b.content) }], columnGap: 18 };
}

/**
 * The count line under "Shopping list". The app's "to buy" number leaves out ticked items, its "Check pantry" staples
 * and the household's own lines, so say which of those are in this count.
 */
export function shoppingSummary(week: ShoppingWeek): string {
  const items = week.aisles.flatMap((a) => a.items);
  const all = [...items, ...week.extra];
  const open = all.filter((i) => !i.done).length;
  const staples = items.filter((i) => i.staple && !i.done).length;
  const own = week.extra.filter((e) => !e.done).length;
  const beyond = [staples ? `${staples} from the app's "Check pantry" list` : "", own ? `${own} you added` : ""].filter(Boolean).join(" and ");
  return [
    `${open} ${open === 1 ? "thing" : "things"} to buy.`,
    all.length > open ? `${all.length - open} already ticked.` : "",
    beyond ? `Includes ${beyond}, which the app's "to buy" number leaves out.` : "",
  ].filter(Boolean).join(" ");
}

function shoppingContent(week: ShoppingWeek): Content[] {
  const blocks = shoppingBlocks(week);
  const body: Content[] = [...(blocks.length ? [twoColumns(blocks)] : []), ...(week.pantry.length ? [pantryContent(week.pantry)] : [])];
  return [
    heading("Shopping list", `${week.title}. ${shoppingSummary(week)} Weights are as the recipes weigh them.`),
    ...(body.length ? body : [{ text: "Nothing left to buy.", fontSize: 11 }]),
  ];
}

// ---------- Prep ----------

/** Space between a cooking line and its card page, so "Keeps to Thu" and "Card p. 7" do not read as one. */
const REF_GAP = 10;

function prepDayContent(d: PrepDayPlan, start: string, cards: boolean, width: number): Content {
  const stack: Content[] = [{ text: d.date < start ? `Before you start: ${d.label}` : d.label, fontSize: 12, bold: true, color: TEAL, margin: [0, 0, 0, 3] }];
  for (const c of d.cook) {
    const meta = [c.amount, `For ${c.eatenAt}`, `${duration(c.activeMin)} hands-on, ${duration(c.totalMin)} in all`, c.keeps].filter(Boolean).join(". ");
    const line = ticked({ text: [{ text: `Make ${c.name}`, bold: true }, { text: `  ${meta}.`, color: MUTED, fontSize: 9 }], fontSize: 10, margin: [0, 0, cards ? REF_GAP : 0, 0] });
    // The reference has its own column: pdfmake resolves a page reference only on the first line of a paragraph.
    if (cards) (line as ContentColumns).columns.push({ width: 62, noWrap: true, text: ["Card p. ", { pageReference: c.cardId }], fontSize: 9, color: MUTED });
    stack.push(line);
  }
  for (const f of d.fromFridge) stack.push({ text: `From the fridge. ${f}`, fontSize: 9.5, margin: [14, 0, 0, 2] });
  if (d.tonight.length) {
    stack.push({ text: "That evening, for later", bold: true, fontSize: 9.5, margin: [0, 2, 0, 2] });
    for (const t of d.tonight) stack.push(ticked({ text: [{ text: `${t.forName}: `, bold: true }, { text: t.text }], fontSize: 9.5 }));
  }
  stack.push(rule(width));
  return { stack, unbreakable: stack.length <= 14 };
}

// ---------- Recipe cards ----------

/** A card up to this tall is kept on one page. */
const MAX_WHOLE_CARD = 560;

/** Rough height in points, on the generous side: a block taller than a page must be allowed to break. */
function cardHeight(card: RecipeCard): number {
  const wide = card.columns.length > 2;
  const chars = wide ? 100 : 52;
  const steps = card.steps.reduce((h, s) => h + 12 * Math.ceil(s.text.length / chars) + (s.cue ? 11 * Math.ceil((s.cue.length + 11) / chars) : 0) + (s.tip ? 11 * Math.ceil((s.tip.length + 5) / chars) : 0) + 4, 0);
  const ingredients = card.ingredients.reduce((h, i) => h + 13 * Math.max(1, Math.ceil(i.name.length / (wide ? 40 : 20))), 30);
  const body = wide ? steps + ingredients : Math.max(steps, ingredients);
  return 70 + body + 12 * (card.ahead.length + Math.ceil(card.storage.length / 110));
}

function cardContent(card: RecipeCard, width: number): Content {
  const single = card.columns.length === 1;
  const header: TableCell[] = [
    { text: single ? card.columns[0]!.title : "Ingredient", bold: true, fontSize: 9 },
    ...card.columns.map((c): TableCell => ({ stack: [{ text: single ? "Amount" : c.title, bold: true }, ...(c.sub ? [{ text: c.sub, color: MUTED, fontSize: 8 }] : [])], fontSize: 9, alignment: "right" })),
  ];
  const wide = card.columns.length > 2;
  const table: Content = {
    table: {
      headerRows: 1,
      widths: ["*", ...card.columns.map(() => (single ? 112 : 72))],
      body: [header, ...card.ingredients.map((i): TableCell[] => [{ text: i.name, fontSize: 9 }, ...i.amounts.map((a): TableCell => ({ text: a, fontSize: 9, alignment: "right" }))])],
    },
    layout: "lightHorizontalLines",
  };
  const method: Content[] = card.steps.map((s, n) => ({
    columns: [
      { text: `${n + 1}.`, width: 14, bold: true },
      {
        width: "*",
        stack: [
          { text: [{ text: s.text }, ...(s.minutes ? [{ text: ` (${s.minutes} min)`, color: MUTED }] : [])] },
          ...(s.cue ? [{ text: [{ text: "Done when: ", bold: true }, { text: s.cue }], fontSize: 8.5, color: MUTED }] : []),
          ...(s.tip ? [{ text: [{ text: "Tip: ", bold: true }, { text: s.tip }], fontSize: 8.5, color: MUTED }] : []),
        ],
      },
    ],
    fontSize: 9.5,
    margin: [0, 0, 0, 4],
  }));
  const stack: Content[] = [
    { text: card.name, fontSize: 13, bold: true, color: TEAL, id: card.id },
    { text: [card.usedFor, card.time].filter(Boolean).join(". "), fontSize: 9, color: MUTED, margin: [0, 1, 0, 1] },
    ...(card.serve ? [{ text: [{ text: "Each plate. ", bold: true }, { text: card.serve }], fontSize: 9 }] : []),
    ...card.ahead.map((a): Content => ({ text: [{ text: "Ahead: ", bold: true }, { text: a }], fontSize: 9 })),
    wide ? { stack: [table, { stack: method, margin: [0, 6, 0, 0] }], margin: [0, 5, 0, 0] } : { columns: [{ width: single ? 250 : 290, stack: [table] }, { width: "*", stack: method }], columnGap: 14, margin: [0, 5, 0, 0] },
    ...(card.storage ? [{ text: [{ text: "Keeping: ", bold: true }, { text: card.storage }], fontSize: 8.5, color: MUTED, margin: [0, 4, 0, 0] as [number, number, number, number] }] : []),
    rule(width),
  ];
  return { stack, unbreakable: cardHeight(card) <= MAX_WHOLE_CARD };
}

// ---------- Nutrition appendix ----------

// Columns shown in the PDF. The Excel file carries the full set.
const PDF_NUTRIENTS: { key: NutrientKey; label: string; digits: number }[] = [
  { key: "kcal", label: "kcal", digits: 0 },
  { key: "protein_g", label: "Protein g", digits: 1 },
  { key: "carbs_g", label: "Carbs g", digits: 1 },
  { key: "fat_g", label: "Fat g", digits: 1 },
  { key: "fibre_g", label: "Fibre g", digits: 1 },
  { key: "freeSugar_g", label: "Free sugar g", digits: 1 },
  { key: "sodium_mg", label: "Sodium mg", digits: 0 },
  { key: "calcium_mg", label: "Calcium mg", digits: 0 },
  { key: "iron_mg", label: "Iron mg", digits: 1 },
  { key: "b12_ug", label: "B12 µg", digits: 2 },
];

const num = (n: number, d: number) => n.toLocaleString("en-CA", { minimumFractionDigits: d, maximumFractionDigits: d });
const th = (text: string, align: "left" | "right" = "right"): TableCell => ({ text, bold: true, color: "#ffffff", fillColor: TEAL, fontSize: 7.5, alignment: align });
const cells = (v: Nutrients, extra: Partial<ContentText> = {}): TableCell[] => PDF_NUTRIENTS.map((n) => ({ text: num(v[n.key], n.digits), fontSize: 7.5, alignment: "right" as const, ...extra }));
/** Text in the outer columns stands in from the end of the fill and the rules. */
const inset: Pick<CustomTableLayout, "paddingLeft" | "paddingRight"> = {
  paddingLeft: (i) => (i === 0 ? 5 : 2),
  paddingRight: (i, node) => (i === node.table.widths!.length - 1 ? 5 : 2),
};
const tight: CustomTableLayout = { hLineWidth: (i) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => RULE, ...inset, paddingTop: () => 1, paddingBottom: () => 1 };
const people: CustomTableLayout = {
  hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : i === 1 ? 2 : 1),
  vLineWidth: () => 0,
  hLineColor: (i) => (i === 1 ? "#000000" : RULE),
  ...inset,
};

function nutritionContent(n: WeekPack["nutrition"]): Content[] {
  const widths = [42, "*", 70, 54, ...PDF_NUTRIENTS.map(() => 33)];
  const out: Content[] = [
    heading("Appendix: nutrition", "Per plate. People with the same portion share a row."),
    {
      table: {
        headerRows: 1,
        widths: ["*", 90, 90, 80, 90, 80],
        body: [
          [th("Person", "left"), th("Protein target"), th("Average protein a day"), th("Of target"), th("Average energy a day"), th("Average fibre a day")],
          ...n.people.map((p): TableCell[] => {
            const a = n.averages.find((x) => x.personId === p.id);
            const right = (text: string): TableCell => ({ text, fontSize: 9, alignment: "right" });
            return [{ text: p.name, fontSize: 9 }, right(`${p.proteinTargetG} g`), right(a ? `${num(a.protein_g, 0)} g` : "-"), right(a ? `${a.proteinPct}%` : "-"), right(a ? `${num(a.kcal, 0)} kcal` : "-"), right(a ? `${num(a.fibre_g, 0)} g` : "-")];
          }),
        ],
      },
      layout: people,
    },
    ...(n.averages.length > 0 ? [{ text: "Averages cover the whole plan.", fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] as [number, number, number, number] }] : []),
    { text: n.notes.join(" "), fontSize: 8, color: MUTED, margin: [0, 4, 0, 10] },
  ];
  for (const d of n.days) {
    out.push({
      unbreakable: d.meals.length + d.totals.length <= 25,
      margin: [0, 0, 0, 8],
      stack: [
        { text: d.label, bold: true, fontSize: 10, color: TEAL, margin: [0, 0, 0, 2] },
        {
          table: {
            headerRows: 1,
            widths,
            body: [
              [th("Meal", "left"), th("Recipe", "left"), th("Who", "left"), th("Portion", "left"), ...PDF_NUTRIENTS.map((c) => th(c.label))],
              ...d.meals.map((m): TableCell[] => [{ text: m.slot, fontSize: 7.5 }, { text: m.recipe, fontSize: 7.5 }, { text: m.who, fontSize: 7.5 }, { text: m.portion, fontSize: 7.5 }, ...cells(m.values)]),
              ...d.totals.map((t): TableCell[] => [
                { text: "Day total", bold: true, fontSize: 7.5, fillColor: SOFT },
                { text: `${t.proteinPct}% of the ${t.proteinTargetG} g protein target`, fontSize: 7.5, fillColor: SOFT },
                { text: t.who, bold: true, fontSize: 7.5, fillColor: SOFT, colSpan: 2 },
                {},
                ...cells(t.values, { bold: true, fillColor: SOFT } as Partial<ContentText>),
              ]),
            ],
          },
          layout: tight,
        },
      ],
    });
  }
  return out;
}

// ---------- The document ----------

interface Part {
  orientation: Orientation;
  content: Content[];
  /** Follow on from the part before instead of starting a page. The first block must not be breakable. */
  joins?: boolean;
}

/**
 * Recipe cards carry on under the end of the prep plan, which often stops high on its page. The heading and the first
 * card move together, so the heading is never left at a page foot. A card too tall to be kept whole starts a page.
 */
function cardsPart(cards: readonly RecipeCard[], width: number, afterPrep: boolean): Part {
  const [first, ...rest] = cards.map((c) => cardContent(c, width)) as [Content, ...Content[]];
  const title = heading("Recipe cards", "Amounts are for what this plan cooks.");
  const joins = afterPrep && cardHeight(cards[0]!) <= MAX_WHOLE_CARD;
  const opening: Content[] = joins ? [{ unbreakable: true, stack: [title, first], margin: [0, 12, 0, 0] }] : [title, first];
  return { orientation: "portrait", content: [...opening, ...rest], joins };
}

/** The document for a pack, with the week grid at a level that already fits one page a week. */
export function packDefinition(pack: WeekPack, level: Parameters<typeof gridContent>[1], options: PdfOptions = {}): TDocumentDefinitions {
  const paper = options.paper ?? DEFAULT_PAPER;
  const sections = options.sections ?? SECTIONS;
  const has = (s: Section) => sections.includes(s);
  const portrait = contentWidth(paper, "portrait");
  const start = pack.schedule.weeks[0]!.from;

  const parts: Part[] = [];
  if (has("week")) parts.push({ orientation: "landscape", content: gridContent(pack.schedule, level, { paper, moreAt: has("prep") ? "in the prep plan" : "in the app" }) });
  if (has("shopping")) for (const w of pack.shopping) parts.push({ orientation: "portrait", content: shoppingContent(w) });
  if (has("prep") && pack.prep.length) {
    parts.push({ orientation: "portrait", content: [heading("Prep plan", "What to cook each day, and what to start the evening before."), ...pack.prep.map((d) => prepDayContent(d, start, has("recipes"), portrait))] });
  }
  if (has("recipes") && pack.cards.length) {
    parts.push(cardsPart(pack.cards, portrait, has("prep") && pack.prep.length > 0));
  }
  if (has("nutrition")) parts.push({ orientation: "landscape", content: nutritionContent(pack.nutrition) });

  const content = parts.flatMap((part, i): Content[] => {
    if (i === 0 || part.joins) return part.content;
    const [first, ...rest] = part.content;
    return [{ stack: [first!], pageBreak: "before", pageOrientation: part.orientation }, ...rest];
  });

  return {
    pageSize: paper,
    pageOrientation: parts[0]?.orientation ?? "portrait",
    pageMargins: [MARGIN.left, MARGIN.top, MARGIN.right, MARGIN.bottom],
    defaultStyle: { font: "Roboto", fontSize: 9.5 },
    info: { title: pack.title, creator: "Protein Kitchen" },
    footer: (page, pages) => ({ text: `Generated ${pack.generatedOn}. Protein Kitchen. Page ${page} of ${pages}`, alignment: "right", fontSize: 8, color: MUTED, margin: [0, 8, MARGIN.right, 0] }),
    content,
  };
}

export async function buildPdf(pack: WeekPack, options: PdfOptions = {}): Promise<Buffer> {
  const paper = options.paper ?? DEFAULT_PAPER;
  const { level } = await fitSchedule(pack.schedule, paper);
  return renderPdf(packDefinition(pack, level, { ...options, paper }));
}
