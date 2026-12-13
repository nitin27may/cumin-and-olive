import { quarterLabel } from "../nutrition/portion";

/**
 * Grams as things you pick up in a shop or measure with a spoon. The sizes are typical ones, for buying and measuring
 * only: they never feed nutrition, and the exports print the weight beside every count so nothing depends on them.
 * An ingredient with `pack_size_g` in /data uses that instead.
 */

interface Unit {
  g: number;
  one: string;
  many: string;
  /** Sold in this container, so the size is worth printing: "2 blocks of 350 g". */
  pack?: boolean;
}

const unit = (g: number, one: string, many = `${one}s`): Unit => ({ g, one, many });
const pack = (g: number, one: string, many = `${one}s`): Unit => ({ g, one, many, pack: true });
const bunch = (g: number) => unit(g, "bunch", "bunches");

const BUY: Record<string, Unit> = {
  onion: unit(150, "onion"),
  tomato: unit(125, "tomato", "tomatoes"),
  potato: unit(200, "potato", "potatoes"),
  "sweet-potato": unit(200, "sweet potato", "sweet potatoes"),
  carrot: unit(70, "carrot"),
  cucumber: unit(250, "cucumber"),
  "red-bell-pepper": unit(150, "pepper"),
  "capsicum-green": unit(150, "pepper"),
  zucchini: unit(200, "zucchini", "zucchini"),
  eggplant: unit(450, "eggplant"),
  beetroot: unit(130, "beet"),
  "fennel-bulb": unit(250, "bulb"),
  "corn-sweet": unit(90, "ear"),
  broccoli: unit(350, "head"),
  cauliflower: unit(600, "head"),
  "cabbage-savoy": unit(900, "head"),
  "lettuce-romaine": unit(500, "head"),
  "coriander-leaves": bunch(80),
  "mint-fresh": bunch(30),
  "parsley-fresh": bunch(60),
  "basil-fresh": bunch(30),
  "spring-onion": bunch(100),
  kale: bunch(200),
  "methi-leaves": bunch(150),
  "lemon-juice": unit(45, "lemon"),
  "lime-juice": unit(30, "lime"),
  "green-chilli": unit(5, "chilli", "chillies"),
  banana: unit(120, "banana"),
  apple: unit(180, "apple"),
  orange: unit(150, "orange"),
  pear: unit(170, "pear"),
  mango: unit(300, "mango", "mangoes"),
  avocado: unit(170, "avocado"),
  kiwi: unit(75, "kiwi"),
  "pita-whole-wheat": unit(60, "pita"),
  "tortilla-whole-wheat": unit(45, "tortilla"),
  "tortilla-corn": unit(28, "tortilla"),
  "tofu-extra-firm": pack(350, "block"),
  tempeh: pack(240, "pack"),
  paneer: pack(340, "block"),
  "greek-yogurt-0pct": pack(750, "tub"),
  "dahi-plain": pack(750, "tub"),
  "cottage-cheese-1pct": pack(500, "tub"),
  "chickpeas-canned": pack(330, "can (540 mL)", "cans (540 mL)"),
  "black-beans-cooked": pack(330, "can (540 mL)", "cans (540 mL)"),
  "great-northern-beans-cooked": pack(330, "can (540 mL)", "cans (540 mL)"),
  "lentils-green-brown-cooked": pack(330, "can (540 mL)", "cans (540 mL)"),
  "tomatoes-canned-whole": pack(796, "can (796 mL)", "cans (796 mL)"),
  "coconut-milk": pack(400, "can (400 mL)", "cans (400 mL)"),
  "mushroom-white": pack(227, "pack"),
  spinach: pack(300, "bag"),
  "edamame-prepared": pack(500, "bag"),
  "edamame-frozen": pack(500, "bag"),
};

/** Poured, not weighed, in a shop. One gram is close enough to one millilitre for buying. */
const MILKS = new Set(["milk-whole", "milk-2pct", "milk-skim", "buttermilk-chaas"]);

/** Grams in one teaspoon. */
const TSP: Record<string, number> = {
  "salt-table": 6, "baking-powder": 4.6, "baking-soda": 4.6, "turmeric-powder": 3, "chili-powder": 2.7, cayenne: 1.8, paprika: 2.3,
  "curry-powder": 2, "black-pepper": 2.3, "cumin-seed": 2.1, "coriander-seed": 1.8, "mustard-seed": 3.3, "fenugreek-seed": 3.7,
  "fennel-seed": 2, "cinnamon-ground": 2.6, "cardamom-ground": 2, "ginger-ground": 1.8, "garlic-powder": 3.1, "onion-powder": 2.4,
  "oregano-dried": 1.8, "thyme-dried": 1.4, "oil-canola": 4.5, "oil-olive": 4.5, "oil-mustard": 4.5, "oil-sesame": 4.5,
  "oil-coconut": 4.5, "oil-sunflower": 4.5, "oil-peanut": 4.5, ghee: 4.3, "lemon-juice": 5, "lime-juice": 5, "soy-sauce-shoyu": 5.3,
  "vinegar-white": 5, "vinegar-red-wine": 5, "vinegar-balsamic": 5.3, "maple-syrup": 6.6, honey: 7, "mustard-prepared": 5,
  tahini: 5, "peanut-butter-natural": 5.3, "chia-seeds": 4, flaxseed: 3.4, "sesame-seeds": 3,
};

/** Cut up in the kitchen, so a count helps the cook as much as the shopper. */
const COOK_COUNT: Record<string, Unit> = {
  ...Object.fromEntries(
    ["onion", "tomato", "potato", "sweet-potato", "carrot", "cucumber", "red-bell-pepper", "capsicum-green", "zucchini", "eggplant", "banana", "avocado", "pita-whole-wheat", "tortilla-whole-wheat", "tortilla-corn", "tofu-extra-firm"].map((s) => [s, BUY[s]!]),
  ),
  garlic: unit(5, "clove"),
  "green-chilli": unit(5, "chilli", "chillies"),
};

/** "350 g", "1.35 kg". */
export function weightText(g: number): string {
  if (g >= 1000) return `${Math.round(g / 10) / 100} kg`;
  return `${g < 10 ? Math.round(g * 10) / 10 : Math.round(g)} g`;
}

export interface Purchase {
  /** What to pick up: "3 blocks", "8 onions", "600 g". */
  amount: string;
  /** The weight behind a count, empty when `amount` already is the weight. */
  detail: string;
}

/** A shopping amount. Counts and packs always round up. */
export function purchase(slug: string, needG: number, packSizeG: number | null = null): Purchase {
  const need = weightText(needG);
  const count = (size: number) => Math.max(1, Math.ceil(needG / size - 0.05));
  if (packSizeG) {
    const n = count(packSizeG);
    return { amount: `${n} ${n === 1 ? "pack" : "packs"}`, detail: `of ${weightText(packSizeG)}, need ${need}` };
  }
  const u = BUY[slug];
  if (u) {
    const n = count(u.g);
    const amount = `${n} ${n === 1 ? u.one : u.many}`;
    return { amount, detail: u.pack ? `of ${weightText(u.g)}, need ${need}` : `about ${need}` };
  }
  const rounded = Math.ceil(needG / 10 - 1e-9) * 10;
  if (MILKS.has(slug)) return { amount: rounded >= 1000 ? `${Math.ceil(rounded / 100) / 10} L` : `${rounded} mL`, detail: "" };
  return { amount: weightText(rounded), detail: "" };
}

/**
 * The words printed around a shopping amount, without saying the noun twice: "7 onions" needs no "Onion" after it,
 * "2 eggplants" keeps only "brinjal", and "3 lemons" bought for "Lemon juice" says what they are for.
 */
export function besideAmount(name: string, { amount, detail }: Purchase): Purchase & { name: string } {
  const noun = /^\d+ (.+)$/.exec(amount)?.[1];
  const [, base = name, extra = ""] = /^(.*?)(?: \((.*)\))?$/.exec(name) ?? [];
  const forms = noun ? [noun, noun.replace(/s$/, ""), noun.replace(/es$/, "")] : [];
  const lower = base.toLowerCase();
  const juice = forms.some((f) => lower === `${f} juice`);
  if (!juice && !forms.includes(lower)) return { name, amount, detail };
  return { name: "", amount, detail: [juice ? "for juice" : extra, detail].filter(Boolean).join(", ") };
}

function spoons(g: number, perTsp: number): string {
  const tsp = g / perTsp;
  if (tsp < 0.2) return "a pinch";
  if (tsp >= 3) {
    const tbsp = Math.round((tsp / 3) * 2) / 2;
    return `${quarterLabel(tbsp)} tbsp`;
  }
  return `${quarterLabel(Math.max(0.25, tsp))} tsp`;
}

/** A recipe quantity: the weight, with a spoon or count beside it where that is how it is measured. */
export function measure(slug: string, g: number): string {
  // Nobody weighs out 4.5 g: whole grams from 1 g up, fives from 20 g.
  const weight = weightText(g >= 20 ? Math.round(g / 5) * 5 : g >= 1 ? Math.round(g) : g);
  // Above a few spoonfuls, weighing is easier than counting spoons.
  if (TSP[slug] && g <= TSP[slug]! * 12) return `${spoons(g, TSP[slug]!)} (${weight})`;
  const u = COOK_COUNT[slug];
  if (u) {
    const n = Math.round((g / u.g) * 2) / 2;
    if (n >= 0.5) return `${weight} (about ${quarterLabel(n)} ${n <= 1 ? u.one : u.many})`;
  }
  return weight;
}
