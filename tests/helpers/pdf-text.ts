import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PdfPage {
  width: number;
  height: number;
  /** Text in reading order as drawn, with runs of white space collapsed. */
  text: string;
}

/** The text and size of every page, read the way a PDF viewer would copy it. */
export async function readPdf(pdf: Uint8Array): Promise<PdfPage[]> {
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const text = content.items.map((i) => ("str" in i ? `${i.str}${i.hasEOL ? "\n" : ""}` : "")).join("").replace(/\s+/g, " ").trim();
      pages.push({ width: Math.round(width), height: Math.round(height), text });
    }
    return pages;
  } finally {
    await doc.loadingTask.destroy();
  }
}

export interface PdfRun {
  text: string;
  left: number;
  right: number;
  /** Distance from the bottom of the page to the baseline. */
  base: number;
}

/** Where each run of text sits on every page, for checks on layout. */
export async function readPdfRuns(pdf: Uint8Array): Promise<PdfRun[][]> {
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pages: PdfRun[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ text: i.str, left: i.transform[4] as number, right: (i.transform[4] as number) + i.width, base: i.transform[5] as number }] : [])));
    }
    return pages;
  } finally {
    await doc.loadingTask.destroy();
  }
}
