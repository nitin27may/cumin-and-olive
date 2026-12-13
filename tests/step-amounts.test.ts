import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadData } from "../lib/data/load";
import { unscaledAmounts } from "../lib/data/rules";
import type { Recipe } from "../lib/schemas";

const data = loadData(path.resolve(__dirname, ".."));
const base = data.recipes.get("matar-paneer")!;
const withStep = (text: string, extra: Partial<Recipe> = {}): Recipe => ({ ...base, steps: [{ text }], advance_prep: [], storage: undefined, ...extra });

describe("amounts in method text", () => {
  it.each([
    "Add peas and 150 ml water.",
    "Add 1.2 litres of water.",
    "Knead 200 g atta with about 120 to 130 ml warm water.",
    "Add the vegetables and a glass of water, cover and cook.",
    "Whisk until smooth with about three glasses of water.",
    "Stir in 2 tbsp oil.",
    "Divide into 8 equal balls.",
    "Rest, divide into eight and roll thin.",
    "Cook 4 thin chillas on a greased pan.",
    "Cook one thin pudla on an oiled pan.",
    "Roll into 12 balls and chill.",
    "Add 150 ml water. Serve 2 parathas for each serving.",
  ])("rejects %s", (text) => {
    expect(unscaledAmounts(withStep(text))).not.toEqual([]);
  });

  it.each([
    "Add the water and simmer.",
    "Add water (about 75 ml for each serving), simmer 8 minutes.",
    "Divide into equal balls, 2 per serving.",
    "Add water a tablespoon at a time.",
    "Bake at 190°C for 25 minutes until set.",
    "Roll each about 15 cm across, turning it two or three times.",
    "Spoon the hummus into a cup and stand the sticks in it.",
    "Pressure cook for 3 whistles, then mash with a spoon and add a pinch of salt.",
    "Roll two discs per paratha.",
  ])("allows %s", (text) => {
    expect(unscaledAmounts(withStep(text))).toEqual([]);
  });

  it("reads cues, tips, soak instructions and storage too", () => {
    const recipe = withStep("Cook.", {
      steps: [{ text: "Cook.", cue: "It has taken up 100 ml.", tip: "Use 5 g ghee." }],
      advance_prep: [{ kind: "soak", ingredient: "chana-dal", lead_hours: 8, instruction: "Soak in 500 ml water" }],
      storage: "Loosen with 50 ml water.",
    });
    expect(unscaledAmounts(recipe)).toHaveLength(4);
  });

  it("leaves routines, which are one serving, to say a glass of water", () => {
    expect(unscaledAmounts(withStep("Stir into a glass of water.", { kind: "routine" }))).toEqual([]);
  });

  it("finds none in the library", () => {
    expect([...data.recipes.values()].flatMap((r) => unscaledAmounts(r).map((t) => `${r.slug}: ${t}`))).toEqual([]);
  });
});
