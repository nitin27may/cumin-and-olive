import { writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect } from "./member-fixture";
import { makeFullDayPlan } from "./side-picker";
import { readPdf } from "../helpers/pdf-text";

const SIZES = { A4: [595, 842], Letter: [612, 792] } as const;

/** Chromium on Linux puts spaces inside words in the PDF's text, so text is compared with all of them removed. */
const squash = (text: string) => text.replace(/\s+/g, "");

/** The page as the browser prints it, on both paper sizes. Returns the A4 text, squashed. */
async function printed(page: Page, name: string): Promise<string> {
  let text = "";
  for (const format of ["A4", "Letter"] as const) {
    const pdf = await page.pdf({ format, preferCSSPageSize: false });
    if (process.env.SHOTS_DIR) writeFileSync(`${process.env.SHOTS_DIR}/print-${name}-${format}.pdf`, pdf);
    const pages = await readPdf(pdf);
    // Chromium rounds A4 up by a point.
    expect(Math.abs(pages[0]!.width - SIZES[format][0]) + Math.abs(pages[0]!.height - SIZES[format][1]), `${name} ${format}`).toBeLessThanOrEqual(2);
    expect(pages.filter((p) => !p.text), `${name} ${format} blank pages`).toHaveLength(0);
    if (format === "A4") text = squash(pages.map((p) => p.text).join(""));
  }
  return text;
}

/** What must be gone on paper: the app's own chrome and anything that only works when tapped. */
async function expectNoChrome(page: Page) {
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: "Main" }).locator("visible=true")).toHaveCount(0);
  await expect(page.locator("header:has(+ #main)")).toBeHidden();
  await expect(page.locator('#main button:not([data-print="keep"]):visible, #main select:visible, #main input:not([type="checkbox"]):visible')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test("the plan, grocery list, prep guide and a recipe print without the app around them", async ({ page }) => {
  test.setTimeout(240_000);
  // The wizard repeats the household's last meals, which an earlier spec may have left at dinner only, with no sides.
  await makeFullDayPlan(page);
  const planPath = new URL(page.url()).pathname;
  const side = (await page.getByTestId("sides").first().textContent())!.replace(/^with /, "").split(", ")[0]!;
  const dish = await page.getByTestId("week").locator('button[data-print="keep"] span.block.font-semibold:visible').first().textContent();

  // The dark theme prints as the light one does.
  await page.evaluate(() => localStorage.setItem("pk-theme", "dark"));
  await page.reload();
  // A printed page is about 700 px wide, so it gets the narrow layout.
  await page.setViewportSize({ width: 700, height: 1000 });
  await expectNoChrome(page);
  await expect(page.getByText("This plan", { exact: true }).locator("visible=true")).toHaveCount(0);
  // Turned to landscape the page is wide enough for the table of the week, and only that.
  await page.setViewportSize({ width: 1050, height: 720 });
  await expect(page.getByTestId("week").getByRole("table")).toBeVisible();
  await expect(page.locator('[data-print="days"]')).toBeHidden();
  if (process.env.SHOTS_DIR) await page.pdf({ path: `${process.env.SHOTS_DIR}/print-plan-landscape.pdf`, format: "A4", landscape: true });
  await page.setViewportSize({ width: 700, height: 1000 });
  const plan = await printed(page, "plan");
  expect(plan).toContain(squash(dish!.slice(0, 12)));
  expect(plan).toContain(squash(side.slice(0, 12)));
  expect(plan).not.toContain(squash("Print or share"));
  expect(plan).not.toContain(squash("Open grocery list"));

  // The day view adds each person's portion of the meal and of its sides.
  await page.emulateMedia({ media: null });
  await page.getByRole("radio", { name: "Day", exact: true }).click();
  await expectNoChrome(page);
  const day = await printed(page, "plan-day");
  expect(day).toContain(squash("Protein and energy today"));
  expect(day).not.toContain(squash("Lock"));

  await page.emulateMedia({ media: null });
  await page.goto("/groceries");
  await expectNoChrome(page);
  await page.emulateMedia({ media: null });
  const pantry = page.locator('details[data-print="open"]');
  await expect(pantry).not.toHaveAttribute("open", "");
  const groceries = await printed(page, "groceries");
  expect(groceries).toContain(squash("to buy"));
  expect(groceries).not.toContain(squash("Copy list"));
  // The cupboard check is printed even though it was closed on screen, and closes again.
  const staple = await pantry.locator("label span").last().textContent();
  expect(groceries).toContain(squash(staple!.slice(0, 8)));
  await expect(pantry).not.toHaveAttribute("open", "");

  await page.goto(`${planPath}/prep`);
  await expectNoChrome(page);
  const prep = await printed(page, "prep");
  expect(prep).toContain(squash("Night before"));
  expect(prep).not.toContain(squash("Copy checklist"));

  await page.emulateMedia({ media: null });
  await page.goto("/recipes/falafel-bowl");
  await expectNoChrome(page);
  const recipe = await printed(page, "recipe");
  expect(recipe).toContain(squash("Ingredients"));
  expect(recipe).not.toContain(squash("Start cooking"));
  expect(recipe).not.toContain(squash("Never suggest this"));
  expect(recipe).not.toContain(squash("How to read this"));
  // Sections that were closed on screen are on paper: what each part is made of, and its steps.
  expect(recipe).toContain(squash("Made from"));
  expect(recipe).toContain(squash("Whisk tahini"));
  await page.evaluate(() => localStorage.removeItem("pk-theme"));
});
