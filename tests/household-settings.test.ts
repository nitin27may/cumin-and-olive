import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "../lib/db/schema";
import { resolveHouseholdAccess } from "../lib/auth/household-access";
import { requireMember } from "../lib/auth/access";
import { getDb } from "../lib/server/context";
import { adoptBrowserDefaults, readHouseholdSettings, saveHouseholdSettings } from "../lib/server/household-settings";
import { currentPlanId, getHouseholdSettings, householdToday } from "../lib/server/queries";
import { APP_TZ, todayISO } from "../lib/server/time";
import { browserDefaults, HouseholdSettingsInput, resolveSettings } from "../lib/household/settings";
import { formatDay } from "../lib/planner/dates";
import { dayLabel } from "../lib/export/model";
import { openDb, type DbHandle } from "./helpers/db";

vi.mock("../lib/auth/access", () => ({ requireMember: vi.fn() }));
vi.mock("../lib/server/context", () => ({ getDb: vi.fn(), getData: vi.fn() }));

const unset = { timeZone: null, locale: null, paperSize: null };

describe("household settings values", () => {
  it("falls back to the instance zone, en-CA and A4", () => {
    expect(resolveSettings(undefined, "UTC")).toEqual({ timeZone: "UTC", locale: "en-CA", paper: "a4" });
    expect(resolveSettings({ timeZone: "No/Where", locale: "xx", paperSize: "a3" }, "UTC")).toEqual({ timeZone: "UTC", locale: "en-CA", paper: "a4" });
    expect(resolveSettings({ timeZone: "Asia/Kolkata", locale: "en-IN", paperSize: "letter" }, "UTC")).toEqual({ timeZone: "Asia/Kolkata", locale: "en-IN", paper: "letter" });
  });

  it.each([
    ["en-US", "en-US", "letter"],
    ["fr-CA", "en-CA", "letter"],
    ["en-GB", "en-GB", "a4"],
    ["hi-IN", "en-IN", "a4"],
    ["de-DE", "en-CA", "a4"],
    ["en", "en-CA", "a4"],
  ])("starts a %s browser with %s on %s", (language, locale, paper) => {
    expect(browserDefaults(language, "Europe/Paris")).toEqual({ timeZone: "Europe/Paris", locale, paper });
  });

  it("leaves the zone unset when the browser gives nothing usable", () => {
    expect(browserDefaults("en-CA", "Mars/Olympus").timeZone).toBeNull();
    expect(browserDefaults("en-CA", "").timeZone).toBeNull();
  });

  it("refuses a zone, date style or paper that is not one", () => {
    const good = { timeZone: " Pacific/Auckland ", locale: "en-AU", paper: "a4" };
    expect(HouseholdSettingsInput.parse(good).timeZone).toBe("Pacific/Auckland");
    for (const bad of [{ timeZone: "Nowhere" }, { locale: "fr-FR" }, { paper: "a5" }]) {
      expect(HouseholdSettingsInput.safeParse({ ...good, ...bad }).success).toBe(false);
    }
  });

  it("writes a calendar day in the chosen style without moving it", () => {
    expect(formatDay("2026-11-02", "en-US").long).toBe("Monday, Nov 2");
    expect(formatDay("2026-11-02", "en-GB").long).toMatch(/^Monday,? 2 Nov$/);
    expect(dayLabel("2026-11-02", "en-GB")).toMatch(/^Mon,? 2 Nov$/);
  });
});

describe("a household's own day", () => {
  let h: DbHandle;
  // Late on 1 November in Vancouver, already 2 November in Auckland.
  const now = new Date("2026-11-02T02:00:00Z");

  const access = (userId: string) => resolveHouseholdAccess(h.db, userId, "a");
  const stored = () => readHouseholdSettings(h.db, "a");
  const signedIn = (userId: string, role: "owner" | "member") => vi.mocked(requireMember).mockResolvedValue({ userId, role, personId: 1 });

  beforeEach(async () => {
    h = await openDb();
    await h.db.insert(s.households).values({ id: "a", name: "First" });
    await h.db.insert(s.people).values([1, 2].map((id) => ({
      id, householdId: "a", name: `Person ${id}`, sex: "other" as const, birthDate: "2000-01-01",
      heightCm: 170, weightKg: 70, activityLevel: "light" as const, dietFlags: [],
    })));
    await h.db.insert(s.authUsers).values(["owner", "cook"].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
    await h.db.insert(s.householdMembers).values([
      { householdId: "a", userId: "owner", personId: 1, role: "owner" }, { householdId: "a", userId: "cook", personId: 2, role: "member" },
    ]);
    vi.mocked(getDb).mockResolvedValue(h.db);
    signedIn("owner", "owner");
  });
  afterEach(async () => { await h.close(); });

  it("starts unset, on the fallbacks", async () => {
    expect(await stored()).toEqual(unset);
    expect(await getHouseholdSettings()).toEqual({ timeZone: APP_TZ, locale: "en-CA", paper: "a4", complete: false });
  });

  it("takes the owner's browser once and never overwrites a value", async () => {
    await adoptBrowserDefaults(h.db, await access("owner"), "en-GB", "Not/AZone");
    expect(await stored()).toEqual({ timeZone: null, locale: "en-GB", paperSize: "a4" });
    await adoptBrowserDefaults(h.db, await access("owner"), "en-US", "Asia/Kolkata");
    expect(await stored()).toEqual({ timeZone: "Asia/Kolkata", locale: "en-GB", paperSize: "a4" });
    expect((await getHouseholdSettings()).complete).toBe(true);
  });

  it("lets only the owner write", async () => {
    const input = { timeZone: "Asia/Kolkata", locale: "en-IN", paper: "a4" };
    await expect(saveHouseholdSettings(h.db, await access("cook"), input)).rejects.toThrow("owner");
    await expect(adoptBrowserDefaults(h.db, await access("cook"), "en-IN", "Asia/Kolkata")).rejects.toThrow("owner");
    expect(await stored()).toEqual(unset);
  });

  it.each([
    ["Pacific/Auckland", "2026-11-02"],
    ["America/Vancouver", "2026-11-01"],
  ])("reads today in %s", async (timeZone, today) => {
    await saveHouseholdSettings(h.db, await access("owner"), { timeZone, locale: "en-CA", paper: "letter" });
    expect(await householdToday(now)).toBe(today);
    expect(todayISO(now, "UTC")).toBe("2026-11-02");
  });

  it("picks the current plan by the household's date", async () => {
    const plan = async (startDate: string, endDate: string) => {
      const [setup] = await h.db.insert(s.planSetups).values({
        householdId: "a", personIds: [1], startDate, endDate, mealTypes: ["dinner"], cuisineBalance: 0.5, prepStyle: "leftovers",
        healthFocus: { nutrientDense: false, lowSugar: false, light: false }, createdAt: "2026-10-01T00:00:00Z",
      }).returning({ id: s.planSetups.id });
      const [row] = await h.db.insert(s.plans).values({ householdId: "a", setupId: setup!.id, seed: 1, createdAt: "2026-10-01T00:00:00Z" }).returning({ id: s.plans.id });
      return row!.id;
    };
    const sunday = await plan("2026-10-26", "2026-11-01");
    const monday = await plan("2026-11-02", "2026-11-08");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      await h.db.update(s.households).set({ timeZone: "America/Vancouver" }).where(eq(s.households.id, "a"));
      expect(await currentPlanId()).toBe(sunday);
      await h.db.update(s.households).set({ timeZone: "Pacific/Auckland" }).where(eq(s.households.id, "a"));
      expect(await currentPlanId()).toBe(monday);
    } finally { vi.useRealTimers(); }
  });
});
