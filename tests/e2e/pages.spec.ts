import { expect, test } from "@playwright/test";
import { noHorizontalScroll, smallTargets } from "./layout";

test("an unknown address gets the app's not-found page with a 404, inside the shell, on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/no-such-page", "/recipes/nonexistent-library-item"]) {
    const response = await page.goto(url);
    expect(response!.status(), url).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await noHorizontalScroll(page);
    expect(await smallTargets(page, "main a"), url).toEqual([]);
  }
  await page.getByRole("link", { name: "Browse recipes" }).click();
  await expect(page.getByRole("heading", { name: "Recipes", exact: true })).toBeVisible();
});
