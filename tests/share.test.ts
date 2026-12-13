import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShareSheet } from "../components/plan/PlanSheets";
import { SharePdf, ShareWeekText } from "../components/plan/ShareControls";
import { PrintPreparer } from "../components/PrintPreparer";
import { readPaper, savePaper, subscribePaper } from "../lib/export/paper-choice";
import type { MealRow, PlanExport } from "../lib/export/model";
import { openForPrint } from "../lib/print";
import { canSharePdf, copyText, fetchPdf, share } from "../lib/plan/share";
import { weekShareText } from "../lib/plan/share-text";

vi.mock("@/app/actions", () => ({ renamePlan: vi.fn(), repeatPlan: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

const addDay = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function plan(days: number, meals: [day: number, slot: string, recipe: string, extra?: Partial<MealRow>][]): PlanExport {
  const start = "2026-12-14";
  return {
    title: "Meal plan", startDate: start, endDate: addDay(start, days - 1), generatedOn: "2026-12-13",
    weeks: Array.from({ length: Math.ceil(days / 7) }, (_, w) => ({ n: w + 1, from: addDay(start, w * 7), to: addDay(start, Math.min(w * 7 + 6, days - 1)), label: `Week ${w + 1}` })),
    people: [{ id: 1, name: "Asha", proteinTargetG: 90, kcalTarget: null }, { id: 2, name: "Ben", proteinTargetG: 120, kcalTarget: null }],
    meals: meals.flatMap(([day, slot, recipe, extra]) => [1, 2].map((personId) => ({
      week: Math.floor(day / 7) + 1, date: addDay(start, day), slot, recipe, personId, person: String(personId), portion: "1", leftover: false, side: false, ...extra,
    } as MealRow))),
    days: [], averages: [], grocery: [], notes: [],
  };
}

describe("week as text", () => {
  const two = plan(8, [
    [0, "Dinner", "Rajma"], [0, "Dinner", "Basmati rice", { side: true }], [0, "Dinner", "Kachumber", { side: true }],
    [0, "Breakfast", "Besan chilla"], [1, "Lunch", "Rajma", { leftover: true }], [7, "Dinner", "Dal"],
  ]);

  it("is one line per meal, day by day, with sides and leftovers marked", () => {
    const text = weekShareText(two, { week: 1 });
    expect(text.split("\n\n").slice(0, 4)).toEqual([
      "Meal plan, 14 Dec to 20 Dec",
      "Monday 14 Dec\nBreakfast: Besan chilla\nDinner: Rajma, with Basmati rice, Kachumber",
      "Tuesday 15 Dec\nLunch: Rajma (leftover)",
      "Wednesday 16 Dec\nNothing planned",
    ]);
    expect(text).not.toContain("Dal");
  });

  it("uses the plan's name and covers every week unless one is chosen", () => {
    const text = weekShareText(two, { name: "  Exam week " });
    expect(text.startsWith("Exam week, 14 Dec to 21 Dec")).toBe(true);
    expect(text).toContain("Monday 21 Dec\nDinner: Dal");
    expect(weekShareText(two, { week: 3 })).toBe("");
  });

  it("puts two mains of one meal time on the same line", () => {
    expect(weekShareText(plan(1, [[0, "Lunch", "Poha"], [0, "Lunch", "Upma"]]))).toContain("Lunch: Poha; Upma");
  });
});

describe("share sheet and clipboard", () => {
  it("says it cannot share where there is no share sheet", async () => {
    vi.stubGlobal("navigator", {});
    expect(await share({ text: "x" })).toBe("unsupported");
    expect(canSharePdf()).toBe(false);
  });

  it("calls the share sheet at once and tells a closed sheet from a failure", async () => {
    const fn = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Object.assign(new Error(), { name: "AbortError" })).mockRejectedValueOnce(new Error("no"));
    vi.stubGlobal("navigator", { share: fn });
    const first = share({ text: "x" });
    expect(fn).toHaveBeenCalledWith({ text: "x" });
    expect(await first).toBe("shared");
    expect(await share({ text: "x" })).toBe("cancelled");
    expect(await share({ text: "x" })).toBe("failed");
  });

  it("asks about PDF files before offering to share one", () => {
    const canShare = vi.fn(() => true);
    vi.stubGlobal("navigator", { share: vi.fn(), canShare });
    expect(canSharePdf()).toBe(true);
    expect((canShare.mock.calls[0] as unknown as [{ files: File[] }])[0].files[0]!.type).toBe("application/pdf");
  });

  it("copies, and reports a refusal", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("week")).toBe(true);
    expect(await copyText("week")).toBe(false);
  });

  it("keeps the server's file name, and refuses anything that is not a PDF", async () => {
    const pdf = (headers: Record<string, string>) => new Response("%PDF", { status: 200, headers });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(pdf({ "content-type": "application/pdf", "content-disposition": 'attachment; filename="meal-plan-2026-12-14-to-2026-12-20.pdf"' }))
      .mockResolvedValueOnce(pdf({ "content-type": "application/pdf" }))
      .mockResolvedValueOnce(pdf({ "content-type": "text/html" }))
      .mockResolvedValueOnce(new Response("", { status: 500 })));
    const file = await fetchPdf("/a");
    expect([file.name, file.type]).toEqual(["meal-plan-2026-12-14-to-2026-12-20.pdf", "application/pdf"]);
    expect((await fetchPdf("/a")).name).toBe("meal-plan.pdf");
    await expect(fetchPdf("/a")).rejects.toThrow("200");
    await expect(fetchPdf("/a")).rejects.toThrow("500");
  });
});

describe("paper choice", () => {
  const store = () => {
    const values = new Map<string, string>();
    return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) };
  };

  it("says nothing until a size is saved, and tells listeners", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    vi.stubGlobal("localStorage", store());
    const changed = vi.fn();
    const stop = subscribePaper(changed);
    expect(readPaper()).toBeNull();
    savePaper("letter");
    expect(readPaper()).toBe("letter");
    target.dispatchEvent(new Event("storage"));
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    savePaper("a4");
    expect(changed).toHaveBeenCalledTimes(2);
    expect(readPaper()).toBe("a4");
  });

  it("carries on when storage is blocked", () => {
    const blocked = () => { throw new Error("blocked"); };
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => savePaper("letter")).not.toThrow();
    expect(readPaper()).toBeNull();
  });
});

describe("print preparation", () => {
  it("opens closed sections and closes only those afterwards", () => {
    const sections = [{ open: false }, { open: true }];
    const querySelectorAll = vi.fn(() => sections);
    const restore = openForPrint({ querySelectorAll });
    expect(querySelectorAll).toHaveBeenCalledWith('details[data-print="open"]');
    expect(sections.map((s) => s.open)).toEqual([true, true]);
    restore();
    expect(sections.map((s) => s.open)).toEqual([false, true]);
  });

  it("draws nothing", () => {
    expect(renderToStaticMarkup(createElement(PrintPreparer))).toBe("");
  });
});

describe("share controls", () => {
  it("always offers both sharing and copying the text", () => {
    const html = renderToStaticMarkup(createElement(ShareWeekText, { text: "week" }));
    expect(html).toContain("Share as text");
    expect(html).toContain("Copy as text");
  });

  it("offers the PDF to the share sheet only where files can be shared", () => {
    vi.stubGlobal("navigator", {});
    expect(renderToStaticMarkup(createElement(SharePdf, { url: "/x" }))).toContain("download it and attach it");
    vi.stubGlobal("navigator", { share: vi.fn(), canShare: () => true });
    expect(renderToStaticMarkup(createElement(SharePdf, { url: "/x" }))).toContain("Share week pack (PDF)");
  });

  const sheetProps = { open: true, onClose: vi.fn(), planId: 7, name: null, people: [{ id: 1, name: "Asha" }], weeks: 2, planFailed: false, onRetry: vi.fn() };

  it("offers every download before the week's text has arrived", () => {
    const html = renderToStaticMarkup(createElement(ShareSheet, { ...sheetProps, plan: null }));
    expect(html).toContain("Loading the week to share...");
    expect(html).not.toContain("Copy as text");
    expect(html).toContain("/api/plan/7/export?format=pdf");
    expect(html).toContain("/api/plan/7/export?format=xlsx");
    expect(renderToStaticMarkup(createElement(ShareSheet, { ...sheetProps, plan: null, planFailed: true }))).toContain("Try again");
  });

  it("is in the plan's sheet, with A4 chosen outside a household", () => {
    const html = renderToStaticMarkup(createElement(ShareSheet, { ...sheetProps, plan: plan(14, [[0, "Dinner", "Dal"]]) }));
    expect(html).toContain("Paper size follows your household until you pick one on this device.");
    expect(html).toContain('<option value="a4" selected="">A4</option>');
    expect(html).toContain("Week 2");
    expect(html).toContain("Copy as text");
    expect(html).toContain("/api/plan/7/export?format=pdf&amp;paper=a4");
  });
});
