import type { Page } from "@playwright/test";
import { test, expect } from "./member-fixture";

interface Shared { text?: string; files?: { name: string; type: string; size: number }[] }

/** A share sheet that records what it was given. Playwright's browser has none of its own. */
async function fakeShareSheet(page: Page) {
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { __shared: shared, __copied: "" });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (data: { text?: string; files?: File[] }) => {
        shared.push({ text: data.text, files: data.files?.map((f) => ({ name: f.name, type: f.type, size: f.size })) });
        return Promise.resolve();
      },
    });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { Object.assign(window, { __copied: t }); return Promise.resolve(); } } });
  });
}

const shared = (page: Page) => page.evaluate(() => (window as unknown as { __shared: Shared[] }).__shared);

test("a member shares the week as text and the week pack as a file, and the paper size is remembered", async ({ page }) => {
  test.setTimeout(240_000);
  await fakeShareSheet(page);
  await page.goto("/plan/new");
  await page.getByRole("button", { name: "Generate plan", exact: true }).click();
  await expect(page).toHaveURL(/\/plan\/\d+(\?.*)?$/, { timeout: 60_000 });
  const sides = await page.getByTestId("sides").allTextContents();

  for (const [width, height] of [[390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Print or share", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Print or share" });
    await sheet.getByRole("button", { name: "Share as text" }).click();
    await sheet.getByRole("button", { name: "Copy as text" }).click();
    await expect(sheet.getByText("Copied. Paste it into a message or a note.")).toBeVisible();
    const text = (await shared(page)).at(-1)!.text!;
    expect(await page.evaluate(() => (window as unknown as { __copied: string }).__copied)).toBe(text);
    expect(text).toMatch(/^.+, \d+ \w{3} to \d+ \w{3}\n\n\w+day \d+ \w{3}\n/);
    for (const line of sides.slice(0, 3)) for (const name of line.replace(/^with /, "").split(", ")) expect(text).toContain(name);

    const request = page.waitForRequest((r) => r.url().includes("/export?format=pdf"));
    await sheet.getByRole("button", { name: "Share week pack (PDF)" }).click();
    await request;
    await sheet.getByRole("button", { name: "Send the PDF" }).click({ timeout: 90_000 });
    await expect.poll(async () => (await shared(page)).at(-1)?.files?.[0]?.name).toMatch(/^meal-plan-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.pdf$/);
    const file = (await shared(page)).at(-1)!.files![0]!;
    expect(file.type).toBe("application/pdf");
    expect(file.size).toBeGreaterThan(1000);
    // Sheet content stays inside the sheet, and every control is a full tap target on the phone.
    expect(await sheet.evaluate((el) => [...el.querySelectorAll("*")].every((c) => c.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1))).toBe(true);
    if (width < 1024) for (const name of ["Share as text", "Copy as text", "Send the PDF"]) expect((await sheet.getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/share-${width}.png` });
    if (process.env.SHOTS_DIR) await sheet.locator("div.overflow-y-auto").first().evaluate((el) => el.scrollTo(0, el.scrollHeight));
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/share-${width}-end.png` });

    // A different pack is a different file, so it has to be made again.
    const paper = sheet.getByLabel("Paper", { exact: true });
    await paper.selectOption("letter");
    await expect(sheet.getByRole("button", { name: "Share week pack (PDF)" })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Print or share", exact: true }).click();
    await expect(sheet.getByLabel("Paper", { exact: true })).toHaveValue("letter");
    await expect(sheet.getByRole("link", { name: "Download week pack (PDF)" })).toHaveAttribute("href", /paper=letter/);
    await sheet.getByLabel("Paper", { exact: true }).selectOption("a4");
    await page.getByRole("button", { name: "Close Print or share" }).click();
  }
});
