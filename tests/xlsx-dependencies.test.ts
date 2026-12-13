import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { buildPlanExport } from "../lib/export/model";
import { buildWorkbook } from "../lib/export/xlsx";

/**
 * package.json overrides `unzipper` (under exceljs) and `glob` (under archiver-utils) past the ranges their parents ask
 * for, to clear security advisories. These cases open the real workbook and run the code that loads those packages.
 */
const data = loadData(path.resolve(__dirname, ".."));
const dir = mkdtempSync(path.join(tmpdir(), "xlsx-deps-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const excelPackage = createRequire(path.join(process.cwd(), "package.json")).resolve("exceljs/package.json");

const plan = buildPlanExport({
  startDate: "2026-11-02", endDate: "2026-11-02", generatedOn: "2026-11-01",
  people: [{ id: 1, name: "Asha", proteinTargetG: 100, kcalTarget: null }],
  slots: [{ date: "2026-11-02", slot: "lunch", recipeSlug: "dal-tadka", servings: { "1": 2 } }],
  recipes: data.recipes, ingredients: data.ingredients, micros: data.micros,
});

const cellTexts = (values: unknown) => (Array.isArray(values) ? values.map(String) : []);

describe("Excel export with overridden dependencies", () => {
  it("writes a workbook that opens with the planned meal and groceries in it", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildWorkbook(plan)) as unknown as ArrayBuffer);
    const text = (name: string) => {
      const out: string[] = [];
      wb.getWorksheet(name)!.eachRow((row) => out.push(...cellTexts(row.values)));
      return out;
    };
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Week 1", "Daily totals", "Groceries"]);
    expect(text("Week 1")).toContain("Dal tadka");
    expect(text("Groceries")).toContain("Toor dal (arhar)");
  });

  it("still reads it through the streaming reader, which unzips with unzipper", async () => {
    const ExcelJS = (await import("exceljs")).default;
    // exceljs 4.4.0 can only stream a file whose workbook part comes before its sheets (with any unzipper), so re-zip
    // the real workbook in that order. The entries themselves are untouched.
    type Zip = { files: Record<string, { dir: boolean; async(t: "nodebuffer"): Promise<Buffer> }>; file(n: string, b: Buffer): void; generateAsync(o: object): Promise<Buffer> };
    const JSZip = createRequire(excelPackage)("jszip") as { new (): Zip; loadAsync(b: Buffer): Promise<Zip> };
    const source = await JSZip.loadAsync(await buildWorkbook(plan));
    const sheetsLast = Object.keys(source.files).sort((a, b) => Number(a.startsWith("xl/worksheets/")) - Number(b.startsWith("xl/worksheets/")));
    const ordered = new JSZip();
    for (const name of sheetsLast) if (!source.files[name]!.dir) ordered.file(name, await source.files[name]!.async("nodebuffer"));
    const file = path.join(dir, "plan.xlsx");
    writeFileSync(file, await ordered.generateAsync({ type: "nodebuffer" }));

    const rows: string[] = [];
    for await (const sheet of new ExcelJS.stream.xlsx.WorkbookReader(file, { sharedStrings: "cache", worksheets: "emit" })) {
      for await (const row of sheet) rows.push(...cellTexts(row.values));
    }
    expect(rows).toContain("Dal tadka");
  });

  it("still globs files the way archiver-utils asks for them", () => {
    const fromExcel = createRequire(excelPackage);
    const fromArchiver = createRequire(fromExcel.resolve("archiver/package.json"));
    const utils = createRequire(fromArchiver.resolve("archiver-utils/package.json"));
    writeFileSync(path.join(dir, "a.txt"), "a");
    expect((utils("./file.js") as { expand: (o: object, p: string) => string[] }).expand({ cwd: dir }, "*.txt")).toEqual(["a.txt"]);
  });
});
