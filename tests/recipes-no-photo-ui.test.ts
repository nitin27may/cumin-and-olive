import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IngredientTile } from "../components/IngredientTile";
import { CourseTile, RecipeThumb } from "../components/RecipeThumb";
import { SavedViewNote } from "../components/SavedViewNote";

const thumb = (image: string | null, thumbs: string[]) =>
  renderToStaticMarkup(createElement(RecipeThumb, { image, thumbs, className: "aspect-[4/3] w-24" }));

describe("recipe without a photo", () => {
  it.each([[[]], [["/a.webp", "/b.webp"]]])("reserves no photo space with %j ingredient photos", (thumbs) => {
    const html = thumb(null, thumbs);
    expect(html).toBe('<span data-no-photo="true" hidden=""></span>');
  });

  it("still draws a cover photo, or a collage of three", () => {
    expect(thumb("/cover.webp", [])).toContain('src="/cover.webp"');
    expect(thumb(null, ["/a.webp", "/b.webp", "/c.webp"]).match(/<img/g)).toHaveLength(3);
  });

  it.each(["main", "side", "bread", "accompaniment", "snack", "drink", null] as const)("has a decorative course tile for %s, never in a state colour", (course) => {
    const html = renderToStaticMarkup(createElement(CourseTile, { course, cuisine: course ? "indian" : "mexican" }));
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("<svg");
    expect(html).toContain(course ? "text-accent" : "text-primary");
    expect(html).not.toMatch(/bg-(bad|warn|ok)soft/);
  });
});

describe("ingredient tile", () => {
  it.each(["spices", "fruit", "dried-fruit"])("does not use the red state tone for %s", (aisle) => {
    expect(renderToStaticMarkup(createElement(IngredientTile, { aisle }))).not.toContain("bg-badsoft");
  });
});

describe("saved view note", () => {
  const note = (savedDefault: string | null, query: string) =>
    renderToStaticMarkup(createElement(SavedViewNote, { savedDefault, query, onClear: () => {} }));

  it("appears only while the saved view is the one on screen", () => {
    expect(note("time=15", "time=15")).toContain("Your saved view is on.");
    expect(note("time=15", "time=30")).toBe("");
    expect(note(null, "")).toBe("");
  });
});
