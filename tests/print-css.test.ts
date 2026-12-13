import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../app/print.css"), "utf8");

describe("print stylesheet", () => {
  it("is loaded by the app, sets margins and leaves paper size to the print dialog", () => {
    expect(readFileSync(path.resolve(__dirname, "../app/layout.tsx"), "utf8")).toContain('import "./print.css";');
    expect(css).toMatch(/@page\s*{\s*margin:[^}]+}/);
    expect(css).not.toMatch(/\bsize\s*:\s*(A4|letter)/i);
  });
});
