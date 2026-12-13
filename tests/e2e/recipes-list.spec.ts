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

test("a press on Show more during hydration still moves focus to the first new card", async ({ page }) => {
  // Presses the button the moment React owns it, before the first effects have run. A person on a slow phone can do the
  // same; a script waiting for the page to look ready almost never does.
  await page.addInitScript(() => {
    const press = () => {
      const button = [...document.querySelectorAll("main button")].find((b) => b.textContent === "Show more") as HTMLButtonElement | undefined;
      if (button && Object.keys(button).some((key) => key.startsWith("__reactProps"))) return button.click();
      const channel = new MessageChannel();
      channel.port1.onmessage = press;
      channel.port2.postMessage(0);
    };
    document.addEventListener("DOMContentLoaded", press);
  });
  await page.goto("/recipes");
  await expect(page.locator(CARDS)).toHaveCount(72);
  await expect(page.locator(CARDS).nth(36)).toBeFocused();
});

test("filters stay in the URL after the router refreshes the page", async ({ page }) => {
  await page.goto("/recipes");
  await page.getByRole("button", { name: /Filters/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("group", { name: "Course" }).getByRole("button", { name: /^Bread/ }).click();
  // Saving runs a server action that revalidates the page, so Next rewrites the address from what it believes it is.
  await dialog.getByRole("button", { name: "Save as my default" }).click();
  await expect(dialog.getByText("Saved. This view opens first next time.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove default" })).toBeVisible();
  await expect(page).toHaveURL(/course=bread/);
  await dialog.getByRole("button", { name: "Remove default" }).click();
  await expect(dialog.getByText("Default view removed.")).toBeVisible();
  await expect(page).toHaveURL(/course=bread/);
});

test("typing a search quickly keeps every character and the address follows", async ({ page }) => {
  await page.goto("/recipes");
  const search = page.getByRole("searchbox", { name: "Search recipes" });
  await search.pressSequentially("paneer tikka", { delay: 5 });
  await expect(search).toHaveValue("paneer tikka");
  await expect(page).toHaveURL(/q=paneer(\+|%20)tikka/);
});
