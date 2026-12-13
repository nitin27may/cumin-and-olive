import { expect, test } from "./member-fixture";
import { noHorizontalScroll } from "./layout";

test("the household chooses its time zone, date style and paper, and screens follow", async ({ page }) => {
  const save = async (timeZone: string, locale: string, paper: string) => {
    await page.goto("/settings");
    await page.getByLabel("Time zone").fill(timeZone);
    await page.getByLabel("Date style").selectOption(locale);
    await page.getByLabel("Paper size").selectOption(paper);
    await page.getByRole("button", { name: "Save household settings" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  };
  try {
    await save("Pacific/Auckland", "en-GB", "letter");
    await noHorizontalScroll(page);
    await page.reload();
    await expect(page.getByLabel("Time zone")).toHaveValue("Pacific/Auckland");
    await expect(page.getByLabel("Paper size")).toHaveValue("letter");

    await page.goto(`/plan/${process.env.E2E_PREP_PLAN_ID}`);
    await page.getByRole("button", { name: "Print or share" }).click();
    await expect(page.getByRole("dialog").getByLabel("Paper")).toHaveValue("letter");

    await page.goto("/plans");
    await expect(page.getByText(/2 Nov to Sunday,? 8 Nov/).first()).toBeVisible();
  } finally {
    await save("UTC", "en-CA", "a4");
  }
});
