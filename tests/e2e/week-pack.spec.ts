import { test, expect } from "./member-fixture";
import { readPdf } from "../helpers/pdf-text";

test("a member downloads the week pack on A4 or Letter", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.goto("/plan/new");
  await page.getByRole("button", { name: "Generate plan", exact: true }).click();
  await expect(page).toHaveURL(/\/plan\/\d+(\?.*)?$/, { timeout: 60_000 });
  const id = /\/plan\/(\d+)/.exec(page.url())![1]!;

  const res = await request.get(`/api/plan/${id}/export?format=pdf`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="meal-plan-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.pdf"$/);
  expect(res.headers()["cache-control"]).toBe("private, no-store");
  const pages = await readPdf(await res.body());
  expect([pages[0]!.width, pages[0]!.height]).toEqual([842, 595]);
  for (const title of ["Shopping list", "Prep plan", "Appendix: nutrition"]) {
    expect(pages.some((p) => p.text.startsWith(title)), title).toBe(true);
  }
  // The cards may carry on under the end of the prep plan.
  expect(pages.some((p) => p.text.includes("Recipe cards"))).toBe(true);

  // The shopping list's count is the Groceries page's, plus what it says it adds.
  await page.goto("/groceries");
  const app = Number(/(\d+)\s*to buy/.exec(await page.getByRole("complementary", { name: "Shopping summary" }).innerText())![1]);
  const summary = pages.find((p) => p.text.startsWith("Shopping list"))!.text;
  const count = Number(/(\d+) things? to buy/.exec(summary)![1]);
  const added = Number(/Includes (\d+) from/.exec(summary)?.[1] ?? 0);
  expect(count - added).toBe(app);

  const letter = await readPdf(await (await request.get(`/api/plan/${id}/export?format=pdf&paper=letter&sections=week`)).body());
  expect(letter.map((p) => [p.width, p.height])).toEqual(letter.map(() => [792, 612]));
  const fridge = await readPdf(await (await request.get(`/api/plan/${id}/schedule?paper=letter&week=1`)).body());
  expect(fridge.map((p) => [p.width, p.height])).toEqual([[792, 612]]);

  for (const bad of ["paper=legal", "sections=photos", "week=0", "week=99"]) {
    expect((await request.get(`/api/plan/${id}/export?format=pdf&${bad}`)).status(), bad).toBe(400);
  }
});
