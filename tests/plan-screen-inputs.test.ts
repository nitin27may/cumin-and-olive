import { describe, expect, it } from "vitest";
import { effectiveDiet, NO_LIMIT, parseDraft, serializeDraft, timeChoice, type WizardDraft } from "../lib/plan/wizard";
import { formToProfile, profileToForm, DEFAULT_ANON_FORM } from "../lib/plan/anon-profile-form";
import { energyShortKcal, plateTotals, sideViews } from "../lib/plan/meal-amounts";
import { profilePrefill } from "../lib/plan/profile-prefill";
import { applyDietChange, type DietFlag } from "../lib/planner/diet";
import { timeLimitSummary } from "../components/plan-setup/constants";
import type { ProfileInitial } from "../components/ProfileForm";

const flags = (...values: DietFlag[]) => new Set(values);

describe("changing the household's diet switches", () => {
  it("adds what was turned on, removes what was turned off and leaves the rest of a person alone", () => {
    expect(applyDietChange([], flags("vegan"), flags("vegan", "dairy_free"))).toEqual(["dairy_free"]);
    expect(applyDietChange(["vegan"], flags("vegan"), flags("vegan"))).toEqual(["vegan"]);
    expect(applyDietChange(["vegan", "no_onion_garlic"], flags("vegan", "no_onion_garlic"), flags("no_onion_garlic"))).toEqual(["no_onion_garlic"]);
  });

  it("follows the profiles until something is chosen", () => {
    expect([...effectiveDiet(null, [{ diet: ["vegan"] }, {}])]).toEqual(["vegan"]);
    expect([...effectiveDiet([], [{ diet: ["vegan"] }])]).toEqual([]);
  });
});

describe("time limits", () => {
  it("offers the nearest choice that is not stricter than a saved limit", () => {
    expect(timeChoice(null, 20)).toBe(20);
    expect(timeChoice(undefined, NO_LIMIT)).toBe(NO_LIMIT);
    expect(timeChoice(25, 20)).toBe(30);
    expect(timeChoice(2000, 20)).toBe(NO_LIMIT);
  });

  it("says them in words", () => {
    expect(timeLimitSummary(20, 20)).toBe("Every day 20 minutes or less");
    expect(timeLimitSummary(20, NO_LIMIT)).toBe("Weekdays 20 minutes or less, weekends no limit");
  });

  it("survive a refresh, and anything unreadable falls back", () => {
    const fallback: WizardDraft = {
      personIds: [1], length: "7", start: "2026-11-02", customEnd: "2026-11-08", shoppingDay: null, prepDay: null,
      meals: ["dinner"], prepStyle: "variety", weekdayLimit: 20, weekendLimit: NO_LIMIT, diet: null,
      cuisines: [], dinnerStyles: [], proteinRichDinners: false, health: { nutrientDense: true, lowSugar: true, light: true }, pinned: [], prefs: {},
    };
    const saved = parseDraft(serializeDraft({ ...fallback, weekdayLimit: 30, weekendLimit: 45, diet: ["vegan"] }), fallback);
    expect(saved).toMatchObject({ weekdayLimit: 30, weekendLimit: 45, diet: ["vegan"] });
    const broken = parseDraft(serializeDraft({ ...fallback, weekdayLimit: 7 as never, weekendLimit: "x" as never, diet: 4 as never }), fallback);
    expect(broken).toMatchObject({ weekdayLimit: 20, weekendLimit: NO_LIMIT, diet: null });
  });
});

describe("the device profile's diet", () => {
  it("is kept through the form and carried into the account profile", () => {
    const result = formToProfile({ ...DEFAULT_ANON_FORM, weightKg: "70", diet: ["vegan"] });
    if (!result.ok) throw new Error("profile");
    expect(result.profile.diet).toEqual(["vegan"]);
    expect(profileToForm(result.profile).diet).toEqual(["vegan"]);
    const initial: ProfileInitial = { name: "", sex: "male", birthDate: "", heightCm: "", weightKg: "", activityLevel: "moderate", proteinMode: "per_kg", proteinValue: 1.2, kcalTarget: "", reminderTime: "" };
    expect(profilePrefill(result.profile, initial).initial.dietFlags).toEqual(["vegan"]);
  });
});

describe("what a screen says a person eats", () => {
  const main = { proteinG: 20, kcal: 300, servings: { "1": 1.5 } };

  it("adds the sides to the main at each person's portion", () => {
    expect(plateTotals({ ...main, sides: [{ proteinG: 4, kcal: 200, servings: { "1": 0.5 } }] }, 1)).toEqual({ proteinG: 32, kcal: 550 });
    expect(plateTotals(main, 2)).toEqual({ proteinG: 0, kcal: 0 });
  });

  it("reports only a gap worth mentioning", () => {
    expect(energyShortKcal({ kcal: 1500, energyFloorKcal: 1700 })).toBe(200);
    expect(energyShortKcal({ kcal: 1690, energyFloorKcal: 1700 })).toBe(0);
    expect(energyShortKcal({ kcal: 100 })).toBe(0);
    expect(energyShortKcal(undefined)).toBe(0);
  });

  it("names each side and keeps a slug the library no longer has", () => {
    const serving = () => ({ servingG: 100, unit: null });
    const views = sideViews([{ recipeSlug: "rice", servings: { "1": 1 } }, { recipeSlug: "gone", servings: {} }],
      (slug) => (slug === "rice" ? { name: "Rice", perServing: { protein_g: 4, kcal: 200 } } : undefined), serving);
    expect(views.map((v) => [v.name, v.proteinG, v.kcal])).toEqual([["gone", 0, 0], ["Rice", 4, 200]]);
    expect(sideViews(undefined, () => undefined, serving)).toEqual([]);
  });
});
