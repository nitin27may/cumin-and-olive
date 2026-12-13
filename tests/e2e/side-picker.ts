import type { Locator, Page } from "@playwright/test";
import { expect } from "./member-fixture";

/**
 * Opens "Swap side" on the first planned side that has something to take its place; some have nothing within the time
 * limit, and the plan differs from run to run. Returns the meal's button in the week view.
 */
export async function openSideWithAlternative(page: Page): Promise<Locator> {
  const meals = page.getByTestId("week").getByRole("button").filter({ has: page.getByTestId("sides") }).locator("visible=true");
  const dialog = page.getByRole("dialog", { name: "Meal" });
  const options = page.getByRole("dialog", { name: "Swap side" });
  await expect(meals.first()).toBeVisible();
  for (let m = 0; m < await meals.count(); m++) {
    await meals.nth(m).click();
    const swaps = dialog.getByRole("button", { name: /^Swap .+/ });
    await expect(swaps.first()).toBeVisible();
    const sides = await swaps.count();
    for (let i = 0; i < sides; i++) {
      if (i > 0) await meals.nth(m).click();
      await swaps.nth(i).click();
      const pick = options.getByRole("button", { name: /^Pick / }).first();
      await expect(pick.or(options.getByText(/^Nothing else fits/))).toBeVisible();
      if (await pick.isVisible()) return sameMeal(page, meals.nth(m));
      await options.getByRole("button", { name: "Close Swap side" }).click();
    }
  }
  throw new Error("No side in this plan has an alternative.");
}

/**
 * The same meal by its dish and date. A position among the meals that have sides moves to another meal once this one's
 * side is removed.
 */
async function sameMeal(page: Page, meal: Locator): Promise<Locator> {
  const dish = (await meal.locator("span.font-semibold").first().textContent())!;
  const date = (await meal.locator(".sr-only").textContent())!;
  return page.getByTestId("week").getByRole("button").filter({ hasText: dish }).filter({ hasText: date }).locator("visible=true");
}

/** A plan of three meals a day. With dinner alone, the one meal often carries the day and is served without sides. */
export async function makeFullDayPlan(page: Page): Promise<void> {
  await page.goto("/plan/new?step=meals");
  const meals = page.getByRole("group", { name: "Meals to plan" });
  for (const name of ["Breakfast", "Lunch", "Dinner"]) {
    const chip = meals.getByRole("button", { name, exact: true });
    await expect(chip).toBeEnabled();
    if (await chip.getAttribute("aria-pressed") !== "true") await chip.click();
  }
  // Meals is step 2 of 5. The step follows the address a render later, so wait for each one: a click made before then
  // acts on the step it has already left.
  for (let step = 2; step < 5; step++) {
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText(`Step ${step + 1} of 5`)).toBeVisible();
  }
  await page.getByRole("button", { name: "Generate plan", exact: true }).click();
  await expect(page).toHaveURL(/\/plan\/\d+(\?.*)?$/, { timeout: 90_000 });
}
