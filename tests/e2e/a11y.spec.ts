import { test as anonymous } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectNoViolations } from "./a11y-check";
import { test as member, expect } from "./member-fixture";

/** Runs in both projects, so every page here is checked at phone and desktop width. Read-only on purpose. */
const PUBLIC_PAGES = ["/", "/recipes", "/recipes/besan-oat-muffins", "/ingredients", "/ingredients/paneer", "/plan/new", "/sign-in", "/sign-up", "/privacy", "/credits"];
const MEMBER_PAGES = [
  "/", "/plan/new", "/groceries", "/recipes", "/recipes/besan-oat-muffins", "/ingredients", "/foods", "/foods/new",
  "/profiles", "/profiles/new", "/settings", "/account", "/households",
];

async function check(page: Page, path: string, label: string) {
  await page.goto(path, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  await expect(page.locator("h1").first()).toBeVisible();
  await expectNoViolations(page, label);
}

for (const colorScheme of ["light", "dark"] as const) {
  anonymous(`signed-out pages have no WCAG A or AA violations (${colorScheme})`, async ({ page }) => {
    anonymous.setTimeout(180_000);
    await page.emulateMedia({ colorScheme });
    for (const path of PUBLIC_PAGES) await check(page, path, `signed out ${colorScheme}`);
  });

  member(`member pages have no WCAG A or AA violations (${colorScheme})`, async ({ page }) => {
    member.setTimeout(240_000);
    await page.emulateMedia({ colorScheme });
    const plan = `/plan/${process.env.E2E_PREP_PLAN_ID}`;
    for (const path of [...MEMBER_PAGES, plan, `${plan}/prep`, "/recipes/besan-oat-muffins/cook"]) await check(page, path, `member ${colorScheme}`);
  });
}
