/**
 * The product name and tagline. public/sw.js cannot import this and repeats the name; tests/brand.test.ts holds them together.
 * Storage keys, stored format markers, paths and database names keep the former name so existing data stays readable.
 */
export const BRAND = {
  name: "Cumin & Olive",
  tagline: "A week of good food, planned.",
  /** For download filenames. */
  slug: "cumin-and-olive",
} as const;
