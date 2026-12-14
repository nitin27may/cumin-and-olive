import { expect, test } from "@playwright/test";
import { noHorizontalScroll, smallTargets } from "./layout";

/** Holds whether or not the library has recipes of these styles yet: too few of them are filled with other dinners. */
test("a visitor picks a dinner style, sees it at review and gets a full plan", async ({ page }) => {
  await page.goto("/plan/new");
  await page.getByLabel("Name (optional)").fill("Tester");
  await page.getByLabel("Weight, kg").fill("75");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await next.click();
  const styles = page.getByRole("group", { name: "Dinner style" });
  for (const name of ["Grain bowls", "Salad bowls", "Soups"]) await expect(styles.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  await styles.getByRole("button", { name: "Soups" }).click();
  await styles.getByRole("button", { name: "Grain bowls" }).click();
  const rich = page.getByRole("switch", { name: /Protein-rich dinners/ });
  // The input itself is visually hidden; a person taps its label.
  await page.getByText("Protein-rich dinners").click();
  await expect(rich).toBeChecked();
  expect(await smallTargets(page, '[aria-label="Dinner style"] button, [role="switch"]')).toEqual([]);
  await noHorizontalScroll(page);

  await next.click();
  await next.click();
  await expect(page.getByText("Grain bowls, Soups. Protein-rich").first()).toBeVisible();
  await page.getByRole("button", { name: "Generate plan", exact: true }).first().click();
  await expect(page).toHaveURL(/\/plan\/draft$/);
  await expect(page.getByText("This plan is on this device only")).toBeVisible();
  const setup = await page.evaluate(() => (JSON.parse(sessionStorage.getItem("pk-anon-draft") ?? "{}") as { setup?: unknown }).setup);
  expect(setup).toMatchObject({ dinnerStyles: ["grain-bowl", "soup"], proteinRichDinners: true });
  await noHorizontalScroll(page);
});

test("the recipe list offers dinner style and protein-rich filters", async ({ page }) => {
  await page.goto("/recipes");
  await page.getByRole("button", { name: /Filters/ }).click();
  const dialog = page.getByRole("dialog");
  // A style no recipe has yet is listed but cannot be picked, so these are not clicked here.
  const styles = dialog.getByRole("group", { name: "Dinner style" });
  for (const name of [/^Grain bowls/, /^Salad bowls/, /^Soups/]) await expect(styles.getByRole("button", { name })).toBeVisible();
  await dialog.getByRole("group", { name: "Protein" }).getByRole("button", { name: /^Protein-rich/ }).click();
  expect(await smallTargets(page, "dialog button, dialog label"), "filter sheet").toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/protein=25/);
  await noHorizontalScroll(page);
  await page.goto("/recipes?style=soup&protein=25");
  await expect(page.getByRole("heading", { name: "Recipes", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/style=soup/);
});
