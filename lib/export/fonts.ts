import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import pdfmake from "pdfmake";
import type { TDocumentDefinitions } from "pdfmake/interfaces";

/**
 * Roboto sets the pages. It has no Devanagari or Gurmukhi glyphs, so runs in those scripts switch to Noto Sans; without
 * that a Hindi or Punjabi name prints as blanks. next.config.ts traces the same files into the PDF routes.
 */
export const FALLBACK_FONTS = [
  { family: "NotoDevanagari", pkg: "@fontsource/noto-sans-devanagari", file: "noto-sans-devanagari-devanagari", chars: "\\u0900-\\u097F\\u1CD0-\\u1CF9\\uA8E0-\\uA8FF" },
  { family: "NotoGurmukhi", pkg: "@fontsource/noto-sans-gurmukhi", file: "noto-sans-gurmukhi-gurmukhi", chars: "\\u0A00-\\u0A7F" },
] as const;

/** Ligatures off: with them on, "fi" is drawn as one glyph that copies and searches as "f". */
export const FONT_FEATURES = { liga: false, dlig: false } as const;

const resolve = (id: string) => createRequire(path.join(process.cwd(), "package.json")).resolve(id);

let ready = false;
export function ensureFonts(): void {
  if (ready) return;
  const roboto = path.join(path.dirname(resolve("pdfmake/package.json")), "build", "fonts", "Roboto");
  const dirs = [roboto];
  const fonts: Parameters<typeof pdfmake.addFonts>[0] = {
    Roboto: {
      normal: path.join(roboto, "Roboto-Regular.ttf"),
      bold: path.join(roboto, "Roboto-Medium.ttf"),
      italics: path.join(roboto, "Roboto-Italic.ttf"),
      bolditalics: path.join(roboto, "Roboto-MediumItalic.ttf"),
    },
  };
  for (const f of FALLBACK_FONTS) {
    // These packages export LICENSE but not package.json.
    const dir = path.join(path.dirname(realpathSync(resolve(`${f.pkg}/LICENSE`))), "files");
    dirs.push(dir);
    const regular = path.join(dir, `${f.file}-400-normal.woff`);
    const bold = path.join(dir, `${f.file}-700-normal.woff`);
    fonts[f.family] = { normal: regular, bold, italics: regular, bolditalics: bold };
  }
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((file: string) => dirs.some((d) => file.startsWith(d)));
  pdfmake.addFonts(fonts);
  ready = true;
}

const JOINERS = "\\u200C\\u200D";
const ANY_FALLBACK = new RegExp(`[${FALLBACK_FONTS.map((f) => f.chars).join("")}]`);
const SPLIT = new RegExp(`(${FALLBACK_FONTS.map((f) => `[${f.chars}][${f.chars}${JOINERS}]*`).join("|")})`);
const FAMILY = FALLBACK_FONTS.map((f) => [new RegExp(`^[${f.chars}]`), f.family] as const);

/** A string as pdfmake runs, or unchanged when Roboto covers it. */
export function fallbackRuns(text: string): string | { text: string; font?: string }[] {
  if (!ANY_FALLBACK.test(text)) return text;
  return text
    .split(SPLIT)
    .filter(Boolean)
    .map((part) => {
      const font = FAMILY.find(([re]) => re.test(part))?.[1];
      return font ? { text: part, font } : { text: part };
    });
}

/** Applies `fallbackRuns` to every `text` in a document tree, so no layout code has to remember names can be in any script. */
export function withFallbackFonts<T>(node: T): T {
  if (Array.isArray(node)) return node.map((n: unknown) => (typeof n === "string" ? { text: fallbackRuns(n) } : withFallbackFonts(n))) as T;
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [k, k === "text" && typeof v === "string" ? fallbackRuns(v) : typeof v === "function" ? v : withFallbackFonts(v)]),
  ) as T;
}

/** Renders a document with the fonts loaded and applied. */
export async function renderPdf(doc: TDocumentDefinitions): Promise<Buffer> {
  ensureFonts();
  const final: TDocumentDefinitions = {
    ...doc,
    defaultStyle: { font: "Roboto", fontFeatures: FONT_FEATURES, ...doc.defaultStyle } as TDocumentDefinitions["defaultStyle"],
    content: withFallbackFonts(doc.content),
  };
  return Buffer.from(await pdfmake.createPdf(final).getBuffer());
}
