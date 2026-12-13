import { expect, test } from "./member-fixture";
import { noHorizontalScroll, smallTargets } from "./layout";

const CARDS = 'main a[href^="/recipes/"]';

test("the recipe list is paged, filters by course, cuisine and diet, and keeps its length on Back", async ({ page }) => {
  await page.goto("/recipes");
  await expect(page.locator(CARDS)).toHaveCount(36);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.locator(CARDS)).toHaveCount(72);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator(CARDS).nth(36)).toBeFocused();

  const target = page.locator(CARDS).nth(50);
  const href = await target.getAttribute("href");
  await target.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await page.goBack();
  await expect(page.locator(CARDS)).toHaveCount(72);

  await page.getByRole("button", { name: /Filters/ }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Course", "Cuisine", "Diet"]) await expect(dialog.getByRole("group", { name })).toBeVisible();
  await dialog.getByRole("group", { name: "Course" }).getByRole("button", { name: /^Bread/ }).click();
  await dialog.getByRole("group", { name: "Diet" }).getByRole("button", { name: /^Vegan/ }).click();
  expect(await smallTargets(page, "dialog button, dialog label"), "filter sheet").toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/course=bread/);
  await expect(page).toHaveURL(/diet=vegan/);
  await expect(page).not.toHaveURL(/page=/);
  await expect(page.locator(CARDS).first()).toContainText("bread");
  await noHorizontalScroll(page);

  // Filters survive a visit to a recipe, and changing them starts from the first page again.
  const bread = await page.locator(CARDS).first().getAttribute("href");
  await page.locator(CARDS).first().click();
  await expect(page).toHaveURL(new RegExp(`${bread}$`));
  await page.goBack();
  await expect(page).toHaveURL(/course=bread/);
  await expect(page.locator(CARDS).first()).toContainText("bread");
  await page.getByRole("button", { name: "Clear all" }).first().click();
  await expect(page.locator(CARDS)).toHaveCount(36);
});
