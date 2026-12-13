import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rateLimitMessage, RATE_LIMITS } from "../lib/server/rate-limit";
import { openDb, type DbHandle } from "./helpers/db";

let h: DbHandle;
beforeEach(async () => { h = await openDb(); vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(async () => { vi.restoreAllMocks(); await h.close(); });

const take = async (n: number, action: keyof typeof RATE_LIMITS, user: string, now: number) => {
  const out: (string | null)[] = [];
  for (let i = 0; i < n; i++) out.push(await rateLimitMessage(h.db, action, user, now));
  return out;
};

describe("rateLimitMessage", () => {
  const start = 1_700_000_000_000;

  it("refuses once the minute's allowance is spent and lets the next window through", async () => {
    const { max } = RATE_LIMITS["plan-generate"].windows[0];
    expect((await take(max, "plan-generate", "a", start)).every((r) => r === null)).toBe(true);
    expect(await rateLimitMessage(h.db, "plan-generate", "a", start)).toBe(RATE_LIMITS["plan-generate"].message);
    expect(await rateLimitMessage(h.db, "plan-generate", "a", start + 61_000)).toBeNull();
  });

  it("keeps the hourly ceiling when the calls are spread over many minutes", async () => {
    const [minute, hour] = RATE_LIMITS["plan-generate"].windows;
    for (let batch = 0; batch < hour.max / minute.max; batch++) {
      expect((await take(minute.max, "plan-generate", "a", start + batch * 61_000)).every((r) => r === null)).toBe(true);
    }
    expect(await rateLimitMessage(h.db, "plan-generate", "a", start + 10 * 61_000)).not.toBeNull();
  });

  it("counts each account and each action on its own", async () => {
    await take(RATE_LIMITS["plan-generate"].windows[0].max + 1, "plan-generate", "a", start);
    expect(await rateLimitMessage(h.db, "plan-generate", "b", start)).toBeNull();
    expect(await rateLimitMessage(h.db, "photo-upload", "a", start)).toBeNull();
  });
});
