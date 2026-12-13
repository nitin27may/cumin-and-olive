import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActionToast } from "../components/plan/ActionToast";
import { ProteinBar } from "../components/ui";
import { notCounted } from "../lib/plan/meal-amounts";

describe("answering an action where the person is", () => {
  const html = (message: Parameters<typeof ActionToast>[0]["message"]) => renderToStaticMarkup(createElement(ActionToast, { message, onDismiss: vi.fn() }));

  it("keeps both live regions in the page before there is anything to say", () => {
    expect(html(null)).toContain('role="status"');
    expect(html(null)).toContain('role="alert"');
    expect(html(null)).not.toContain("Dismiss message");
  });

  it("fixes a success or an error over the page with a way to dismiss it", () => {
    for (const [tone, region] of [["ok", "status"], ["bad", "alert"]] as const) {
      const out = html({ tone, text: "Swapped to Dal." });
      expect(out).toMatch(new RegExp(`role="${region}" class="contents"><div[^>]*>\\s*<p[^>]*>Swapped to Dal\\.`));
      expect(out).toContain("fixed");
      expect(out).toContain("Dismiss message");
    }
  });
});

describe("the protein bar on a day with a meal left out", () => {
  const bar = (note?: string) => renderToStaticMarkup(createElement(ProteinBar, { value: 40, target: 100, note }));

  it("says why instead of judging the day, in a neutral colour", () => {
    expect(bar(notCounted(1))).toContain("1 meal not counted");
    expect(bar(notCounted(2))).toContain("2 meals not counted");
    expect(bar(notCounted(1))).not.toMatch(/below|bg-bad/);
    expect(bar()).toContain("below");
    expect(bar()).toContain("bg-bad");
  });
});
