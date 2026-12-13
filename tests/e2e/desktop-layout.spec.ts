import { noHorizontalScroll } from "./layout";
import { test, expect } from "./member-fixture";

/** The desktop shell replaces the phone header and bottom bar with a left rail; content must fit beside it. */
for (const width of [1440, 1024]) {
  test(`desktop shell at ${width}px has a rail, no bottom bar and no sideways scroll`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 900 });
    const plan = `/plan/${process.env.E2E_PREP_PLAN_ID}`;
    for (const path of ["/", plan, `${plan}/prep`, "/plan/new", "/groceries", "/recipes", "/recipes/besan-oat-muffins", "/ingredients", "/foods", "/profiles", "/settings"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("h1").first(), path).toBeVisible();
      const rail = page.locator("aside").filter({ has: page.getByRole("link", { name: "Recipes", exact: true }) });
      await expect(rail, path).toBeVisible();
      await expect(page.locator("header").filter({ has: page.getByRole("link", { name: "Protein Kitchen" }) }), path).toBeHidden();
      await expect(page.locator('nav[class*="bottom-0"]'), path).toBeHidden();
      await noHorizontalScroll(page);
      const railRight = (await rail.boundingBox())!;
      expect((await page.locator("#main").boundingBox())!.x, path).toBeGreaterThanOrEqual(railRight.x + railRight.width - 1);
    }
  });
}
