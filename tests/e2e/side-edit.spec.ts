import { noHorizontalScroll } from "./layout";
import { expect, test } from "./member-fixture";
import { makeFullDayPlan, openSideWithAlternative } from "./side-picker";

test("week cells carry protein and time, a side can be swapped and removed, and losing the connection is said plainly", async ({ page, context }) => {
  test.setTimeout(400_000);
  await makeFullDayPlan(page);
  const week = page.getByTestId("week");
  await expect(week.getByTestId("meal-numbers").locator("visible=true").first()).toContainText(/g protein/);

  const meal = await openSideWithAlternative(page);
  const dialog = page.getByRole("dialog", { name: "Meal" });
  const options = page.getByRole("dialog", { name: "Swap side" });
  await noHorizontalScroll(page);
  const from = (await options.locator("strong").first().innerText()).trim();
  const pick = options.getByRole("button", { name: /^Pick / }).first();
  const to = (await pick.getAttribute("aria-label"))!.replace("Pick this: ", "");
  await pick.click();
  await expect(page.getByTestId("action-toast")).toContainText(`Swapped to ${to}.`);
  await expect(meal).toContainText(to);
  await expect(meal).not.toContainText(from);

  await meal.click();
  await dialog.getByRole("button", { name: `Remove side: ${to}`, exact: true }).click();
  await dialog.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByTestId("action-toast")).toContainText(`${to} removed.`);
  await page.reload();
  await expect(meal).not.toContainText(to);

  await context.setOffline(true);
  await expect(page.getByText("You are offline. Reconnect to open pages and save changes.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/You are offline/)).toHaveCount(0);
});
