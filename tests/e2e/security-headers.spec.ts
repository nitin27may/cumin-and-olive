import { test, expect } from "./member-fixture";

/**
 * The page policy must not get in the way of the app. This server runs in development, where eval is allowed, so an
 * eval in the production bundle is not caught here (instrumentation-client.ts covers the one known case, Zod).
 */
test("the main screens, including the spreadsheet, load with no policy violations", async ({ page }) => {
  test.setTimeout(180_000);
  const violations: string[] = [];
  await page.exposeBinding("__violation", (_source, violation: string) => { violations.push(`${new URL(page.url()).pathname}: ${violation}`); });
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => {
    (window as never as { __violation(v: string): void }).__violation(`${e.violatedDirective} ${e.blockedURI}`);
  }));

  const plan = `/plan/${process.env.E2E_PREP_PLAN_ID}`;
  for (const path of ["/", plan, `${plan}/prep`, "/plan/new", "/groceries", "/recipes", "/recipes/besan-oat-muffins", "/recipes/besan-oat-muffins/cook", "/ingredients", "/foods/new", "/profiles", "/settings", "/account"]) {
    const response = await page.goto(path);
    expect(response!.headers()["content-security-policy"], path).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    await page.waitForLoadState("networkidle");
  }
  await page.goto(plan);
  // The spreadsheet view is offered on wide screens only.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("radio", { name: "Sheet", exact: true }).click();
  await expect(page.locator(".sheet-host canvas").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  expect(violations).toEqual([]);

  // And it still blocks what it is there to block.
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<img src="/missing.png" onerror="window.__injected=true">'));
  await expect.poll(() => violations.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as never as { __injected?: boolean }).__injected)).toBeUndefined();
});
