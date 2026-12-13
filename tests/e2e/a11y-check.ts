import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Violations that are recorded and not yet fixed, by path pattern and axe rule id. Anything else fails.
 * Delete an entry when the screen is fixed; keep this list short and give the reason.
 */
export const KNOWN: { path: RegExp; rule: string; why: string }[] = [];

export async function expectNoViolations(page: Page, label: string) {
  const path = new URL(page.url()).pathname;
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const known = new Set(KNOWN.filter((k) => k.path.test(path)).map((k) => k.rule));
  expect.soft(
    violations.filter((v) => !known.has(v.id)).map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => `${n.target.join(" ")} [${n.any[0]?.message ?? n.failureSummary ?? ""}]`).join(" | ")}`),
    `${label} ${path}`,
  ).toEqual([]);
}
