"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FilterToolbar } from "@/components/FilterToolbar";
import { SavedViewNote } from "@/components/SavedViewNote";
import { CourseTile, hasPicture, RecipeThumb } from "@/components/RecipeThumb";
import { Button, Pill } from "@/components/ui";
import { anonymousRecipeFilters, COURSE_LABELS, CUISINE_LABELS, recipeFilters } from "@/lib/filters/recipes";
import type { RecipeCardData } from "@/lib/filters/recipes";
import { pageCount, visiblePage } from "@/lib/filters/paging";
import { replaceUrl } from "@/lib/filters/replace-url";

export type { RecipeCardData } from "@/lib/filters/recipes";

export function RecipesClient({ recipes, savedDefault, mode = "member" }: { recipes: RecipeCardData[]; savedDefault: string | null; mode?: "member" | "anonymous" }) {
  const anonymous = mode === "anonymous";
  return (
    <FilterToolbar list="recipes" def={anonymous ? anonymousRecipeFilters : recipeFilters} items={recipes} savedDefault={anonymous ? null : savedDefault} canSaveView
      noun={{ one: "recipe", many: "recipes" }} searchLabel="Search recipes" searchPlaceholder="Search recipes">
      {(shown, { query, clear }) => (
        <>
          {anonymous ? null : <SavedViewNote savedDefault={savedDefault} query={query} onClear={clear} />}
          <RecipeList recipes={shown} query={query} anonymous={anonymous} />
        </>
      )}
    </FilterToolbar>
  );
}

/**
 * One page of cards with a button for more. The page number is also kept in the URL, so Back from a recipe returns to the
 * same length of list. A change of search, sort or filter starts again at the first page (and drops it from the URL).
 */
function RecipeList({ recipes, query, anonymous }: { recipes: RecipeCardData[]; query: string; anonymous: boolean }) {
  const params = useSearchParams();
  const [paged, setPaged] = useState(() => ({ query, wanted: params.get("page") }));
  if (paged.query !== query) setPaged({ query, wanted: null });
  const pages = pageCount(paged.query === query ? paged.wanted : null, recipes.length);
  const shown = visiblePage(recipes, pages);
  const list = useRef<HTMLUListElement>(null);
  const focusFrom = useRef<number | null>(null);

  // The button moves below the new cards, so keyboard and screen reader users are taken to the first of them.
  // A press while the page is still hydrating can run this effect's first pass after the press and before the new cards
  // are drawn, so the request is kept until the card it asks for exists.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || shown.length <= from) return;
    focusFrom.current = null;
    list.current?.querySelectorAll("a")[from]?.focus({ preventScroll: true });
  }, [shown.length]);

  const showMore = () => {
    const next = new URLSearchParams(window.location.search);
    next.set("page", String(pages + 1));
    focusFrom.current = shown.length;
    setPaged({ query, wanted: next.get("page") });
    replaceUrl(`${window.location.pathname}?${next}`);
  };

  return (
    <>
      <ul ref={list} className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => <li key={r.slug}><RecipeCard recipe={r} anonymous={anonymous} /></li>)}
      </ul>
      {shown.length < recipes.length ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          <p className="text-sm text-muted tabular-nums">Showing {shown.length} of {recipes.length}</p>
          <Button variant="secondary" onClick={showMore}>Show more</Button>
        </div>
      ) : null}
    </>
  );
}

/** A compact row: the picture when there is one, otherwise a small course tile. */
function RecipeCard({ recipe: r, anonymous }: { recipe: RecipeCardData; anonymous: boolean }) {
  return (
    <Link href={`/recipes/${r.slug}`} className="group flex h-full gap-3 rounded-card border border-line bg-surface p-3 transition-colors hover:border-primary">
      {hasPicture(r.image, r.thumbs)
        ? <RecipeThumb image={r.image} thumbs={r.thumbs} className="size-20 shrink-0 self-start rounded-control" />
        : <CourseTile course={r.course} cuisine={r.cuisine} />}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold leading-snug group-hover:underline">{r.name}</h2>
        <p className="mt-0.5 text-sm text-muted">{CUISINE_LABELS[r.cuisine]}, {r.course ? COURSE_LABELS[r.course].toLowerCase() : "part of a meal"}</p>
        <p className="mt-1 text-sm tabular-nums"><span className="font-display text-lg font-bold">{Math.round(r.proteinG)} g protein</span><span className="text-muted">, {Math.round(r.kcal)} kcal, {r.activeMin} min active</span></p>
        <div className="mt-1.5 flex flex-wrap gap-1 empty:hidden">
          {r.dense ? <Pill tone="ok">Nutrient-dense</Pill> : null}
          {r.light ? <Pill tone="info">Light</Pill> : null}
          {r.lowSugar ? <Pill tone="info">Low sugar</Pill> : null}
          {r.tags.includes("high-fibre") ? <Pill tone="info">High fibre</Pill> : null}
          {anonymous ? null : r.favourite ? <Pill tone="warn">Favourite</Pill> : null}
          {r.kind === "component" || anonymous ? null : r.tested ? <Pill tone="ok">Tested{r.rating ? ` ${r.rating}/5` : ""}</Pill> : <Pill>Draft</Pill>}
          {r.banned ? <Pill tone="bad">Hidden</Pill> : null}
        </div>
      </div>
    </Link>
  );
}
