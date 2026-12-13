import { eq } from "drizzle-orm";
import { openPostgres } from "../../lib/db/postgres/client";
import * as s from "../../lib/db/schema";
import { noHorizontalScroll } from "./layout";
import { expect, test } from "./member-fixture";
import { e2eTarget } from "./target";

/** The longest name a profile accepts, once with spaces and once as a single unbreakable word. */
const NAMES = ["Venkataraghavan Subramanian Iyer Chandrasekharan Family Cook", "W".repeat(60)];
const HOUSEHOLD = "00000000-0000-4000-8000-000000000001";

test("60-character profile names do not push any page wider than a narrow phone", async ({ page }) => {
  test.setTimeout(180_000);
  const handle = openPostgres(e2eTarget(process.env.POSTGRES_E2E_URL));
  const ids: number[] = [];
  try {
    for (const name of NAMES) {
      const [row] = await handle.db.insert(s.people).values({
        householdId: HOUSEHOLD, name, sex: "other", birthDate: "2000-01-01", heightCm: 170, weightKg: 70,
        activityLevel: "light", dietFlags: [],
      }).returning({ id: s.people.id });
      ids.push(row!.id);
    }
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ["/profiles", "/", `/plan/${process.env.E2E_PREP_PLAN_ID}`]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await noHorizontalScroll(page);
      }
      await page.goto("/plan/new?step=who");
      for (const name of NAMES) {
        const chip = page.getByRole("button", { name, exact: true });
        await expect(chip).toBeEnabled();
        // The wizard keeps its draft between visits, so a profile may already be selected.
        if (await chip.getAttribute("aria-pressed") !== "true") await chip.click();
        await expect(chip).toHaveAttribute("aria-pressed", "true");
      }
      await noHorizontalScroll(page);
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await noHorizontalScroll(page);
      await page.getByRole("button", { name: "All ingredients", exact: true }).click();
      const picker = page.getByRole("radiogroup", { name: "Choose person" });
      await expect(picker).toBeVisible();
      await noHorizontalScroll(page);
      // Every choice stays inside the screen, including inside the full-screen picker.
      for (const choice of await picker.getByRole("radio").all()) {
        const box = (await choice.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    }
  } finally {
    for (const id of ids) await handle.db.delete(s.people).where(eq(s.people.id, id));
    await handle.close();
  }
});
