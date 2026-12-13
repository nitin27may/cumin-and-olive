import { expect, test, type Page } from "@playwright/test";
import { smallTargets } from "./layout";

async function makeDevicePlan(page: Page) {
  await page.goto("/plan/new");
  await page.getByLabel("Weight, kg").fill("75");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Generate plan", exact: true }).first().click();
  await expect(page).toHaveURL(/\/plan\/draft$/);
}

test("radios and day tabs move with the arrow keys and are one tab stop each", async ({ page }) => {
  await page.goto("/plan/new");
  const length = page.getByRole("radiogroup", { name: "Plan length" });
  const radio = (name: string) => length.getByRole("radio", { name, exact: true });
  await expect(radio("7 days")).toBeEnabled();
  await radio("7 days").focus();
  await page.keyboard.press("ArrowRight");
  await expect(radio("14 days")).toBeFocused();
  await expect(radio("14 days")).toBeChecked();
  await page.keyboard.press("End");
  await expect(radio("Custom")).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(radio("7 days")).toBeChecked();
  await expect(length.locator('[tabindex="0"]')).toHaveCount(1);

  await makeDevicePlan(page);
  await page.getByRole("radio", { name: "Day", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Days" });
  await tabs.getByRole("tab").first().click();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab").nth(1)).toBeFocused();
  await expect(tabs.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs.getByRole("tab").last()).toHaveAttribute("aria-selected", "true");
  await expect(tabs.locator('[tabindex="0"]')).toHaveCount(1);
});

test("a form says what is wrong under the field, in the app's words, only after an attempt", async ({ page }) => {
  await page.goto("/sign-in");
  const email = page.getByLabel("Email", { exact: true });
  await expect(email).not.toHaveAttribute("aria-invalid", "true");
  await email.fill("cook@");
  await page.getByRole("button", { name: "Email me a code", exact: true }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription("Enter an email address like name@example.com.");
  await email.fill("cook@example.test");
  await expect(email).not.toHaveAttribute("aria-invalid", "true");
});

test.describe("a wide touch screen", () => {
  test.use({ viewport: { width: 1280, height: 900 }, hasTouch: true, isMobile: true });

  test("keeps 44 px tap targets", async ({ page }) => {
    for (const path of ["/", "/plan/new", "/recipes", "/sign-in"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      expect(await smallTargets(page, "aside button, aside nav a, main button, main input, main select, main [role=radio]"), path).toEqual([]);
    }
  });
});
