import type { Page } from "@playwright/test";
import { noHorizontalScroll } from "./layout";
import { expect, test } from "./member-fixture";

async function generate(page: Page) {
  await page.getByRole("button", { name: "Generate plan", exact: true }).click();
  await expect(page).toHaveURL(/\/plan\/\d+(\?.*)?$/, { timeout: 60_000 });
}

test("a diet switch says it changes the profile, and skip and regenerate answer on screen", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 360, height: 740 });

  // Said on the card before anything is switched, then by name once something is.
  await page.goto("/plan/new?step=food");
  const diet = page.getByRole("region", { name: "Diet" });
  await expect(diet).toContainText("when you generate the plan, and applies to other plans too");
  const vegan = diet.getByRole("switch", { name: /^Vegan/ });
  // The card is server rendered, and a forced click before hydration changes nothing.
  await expect(vegan).toBeEnabled();
  const wasOn = await vegan.isChecked();
  await vegan.setChecked(!wasOn, { force: true });
  await expect(diet).toContainText(wasOn ? /Vegan will be removed from .+ profile/ : /Vegan will be saved to .+ profile/);
  await vegan.setChecked(wasOn, { force: true });
  await expect(diet).not.toContainText(/Vegan will be/);

  await page.goto("/plan/new");
  await generate(page);
  const week = page.getByTestId("week");
  const toast = page.getByTestId("action-toast");

  const dinner = week.getByRole("button", { name: /^Dinner/ }).locator("visible=true").nth(3);
  await dinner.scrollIntoViewIfNeeded();
  await dinner.click();
  await page.getByRole("dialog", { name: "Meal" }).getByRole("button", { name: "Skip this meal", exact: true }).click();
  await expect(toast.getByText(/is off the plan and the grocery list/)).toBeInViewport();
  await expect(week).toContainText("1 meal not counted");

  await week.locator("ul[data-print=days] > li h3 button").nth(3).click();
  const skipped = page.getByRole("listitem").filter({ hasText: "Not counted in protein or energy." });
  await expect(skipped).toHaveCount(1);
  await expect(skipped).not.toContainText("You get");
  await expect(page.getByRole("complementary", { name: "Protein and energy today" })).toContainText("1 meal not counted");

  await page.getByRole("button", { name: "Regenerate", exact: true }).locator("visible=true").click();
  const confirm = page.getByRole("dialog", { name: "Regenerate plan" });
  await expect(confirm).toContainText("This cannot be undone.");
  await confirm.getByRole("button", { name: "Replace meals", exact: true }).click();
  await expect(toast.getByText("New plan made. Locked meals were kept.")).toBeInViewport({ timeout: 30_000 });
  await toast.getByRole("button", { name: "Dismiss message" }).click();
  await expect(toast).not.toContainText("New plan made");
  await noHorizontalScroll(page);
});
