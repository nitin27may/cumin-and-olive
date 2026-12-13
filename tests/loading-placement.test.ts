import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]);

describe("loading.tsx placement", () => {
  it("never sits above a page that can answer 404, which streaming would turn into a 200", () => {
    const loading = files("app").filter((f) => f.endsWith("loading.tsx"));
    expect(loading.length).toBeGreaterThan(0);
    for (const file of loading) {
      const below = files(path.dirname(file)).filter((f) => f.endsWith("page.tsx"));
      expect(existsSync(path.join(path.dirname(file), "page.tsx")), file).toBe(true);
      for (const page of below) expect(readFileSync(page, "utf8"), `${page} is under ${file}`).not.toMatch(/\bnotFound\(\)/);
    }
  });
});
