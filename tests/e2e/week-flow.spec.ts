import { noHorizontalScroll } from "./layout";
import { expect, test } from "./member-fixture";

test("the week view carries meal actions, and plans can be named, repeated and listed on a narrow phone", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/plan/new");
  await page.getByRole("button", { name: "Generate plan", exact: true }).click();
  await expect(page).toHaveURL(/\/plan\/\d+(\?.*)?$/, { timeout: 60_000 });
  const first = new URL(page.url()).pathname;
  const week = page.getByTestId("week");
  await expect(week).toBeVisible();
  await noHorizontalScroll(page);

  const dinner = week.getByRole("button", { name: /^Dinner/ }).locator("visible=true").first();
  await dinner.click();
  const sheet = page.getByRole("dialog", { name: "Meal" });
  await sheet.getByRole("button", { name: "Eating out", exact: true }).click();
  await expect(dinner).toHaveAccessibleName(/Eating out/);
  await page.reload();
  await expect(dinner).toHaveAccessibleName(/Eating out/);
  await dinner.click();
  await sheet.getByRole("button", { name: "Cook it after all", exact: true }).click();
  await expect(dinner).not.toHaveAccessibleName(/Eating out/);

  const name = `Synthetic week ${Date.now()}`;
  await page.getByRole("button", { name: "Name this plan", exact: true }).locator("visible=true").click();
  await page.getByLabel("Plan name").fill(name);
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

  await page.getByRole("button", { name: "Repeat this plan", exact: true }).locator("visible=true").click();
  await page.getByRole("button", { name: "Copy plan", exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(`${first}(\\?.*)?$`), { timeout: 60_000 });
  await expect(page).toHaveURL(/\/plan\/\d+$/);
  await expect(page.getByTestId("week")).toBeVisible();

  await page.goto("/plans");
  await expect(page.getByRole("heading", { level: 1, name: "Plans" })).toBeVisible();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await noHorizontalScroll(page);
});
