# Week pack: the plan PDF, rebuilt for cooking and shopping

Stage record for audit Phase 2, export engine (2.1, 2.2, 2.3, 2.6, 2.7). The "Print or share" button, a saved paper setting and share links come after the Phase 1 screens.

## Scope

`GET /api/plan/<id>/export?format=pdf` returns, in order:

1. The week grid, one landscape page per week (the fridge sheet layout).
2. A shopping list per week, portrait, two columns, tick boxes, kitchen units with the weight beside them. Cupboard staples are a "Check you have" list. The household's own grocery items are included.
3. The prep plan by day: what to cook (with the page of its card), what comes from the fridge, what to start that evening.
4. A card for everything cooked, parts and routines included, with amounts for what the plan cooks, the method with "Done when" cues, and storage.
5. Appendix: nutrition tables, landscape. People with the same portion share a row.

| Parameter | Meaning |
| --- | --- |
| `paper=a4` or `letter` | Default A4. Also applies to `format=xlsx` and to the fridge schedule. |
| `week=<n>` | PDF only. That week's meals, shopping and cooking. |
| `sections=week,shopping,prep,recipes,nutrition` | PDF only. Default all. |
| `tobuy=1` | PDF only. Leave out what is ticked on the grocery list. |

## Permission boundaries

Unchanged: `routeAccess` first, household scoping through `getPlanView`, reads only, `Cache-Control: private, no-store`.

## Acceptance cases

`tests/week-pack.test.ts` reads the generated PDFs with pdfjs: section order, page size and orientation on both papers, every cooked recipe on a card, page references, a two-week plan, a 60-character name, Devanagari and Gurmukhi text, "fi" words copying correctly. `tests/e2e/week-pack.spec.ts` covers the route.

## Gotchas

- Shop and count sizes (a 350 g block of tofu, a 150 g onion, grams per teaspoon) live in `lib/export/kitchen-units.ts`. They are typical sizes, not sourced data, and never feed nutrition. `pack_size_g` in `/data` overrides them.
- The prep guide on screen rounds a part up to whole batches. The pack and the fridge sheet scale parts, and their soak and marinade weights, to what the plan needs, so they agree with the shopping list.
- Ticks on the grocery list are per plan, not per week, so a ticked item shows as ticked in every week's list.
- A new script needs a fallback font in `lib/export/fonts.ts` and its files in `PDF_FONT_GLOBS`.
- Cards scale the ingredient table, not the method text, so method text names the ingredient ("add the water") or gives the amount for each serving. `pnpm validate` rejects any other weight, volume or piece count in recipe and component text (`unscaledAmounts` in `lib/data/rules.ts`). Routines are exempt. Loose measures (a spoon, a pinch, a handful) and counts of whole ingredients are not checked.
