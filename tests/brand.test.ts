import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import manifest from "../app/manifest";
import { BRAND } from "../lib/brand";

it("names the product consistently, including in the service worker, which cannot import the brand module", () => {
  expect(BRAND).toMatchObject({ name: "Cumin & Olive", tagline: "A week of good food, planned." });
  expect(manifest()).toMatchObject({ name: BRAND.name, short_name: BRAND.name });
  expect(manifest().description).toContain(BRAND.tagline);
  expect(readFileSync("public/sw.js", "utf8")).toContain(`data.title || "${BRAND.name}"`);
});
