# Dinner bowls, salad bowls and soups: research notes

Notes behind the `dish_style` dinners. All recipe text is original. Web sources were used for ideas, structure and food safety, not copied.

## What makes these dinners work

| Style | Build | Why people like it |
|---|---|---|
| Grain bowl | Grain, beans or lentils, a second protein, two or three vegetables, pickle or salsa, sauce, crunch | Each part can be made ahead and swapped, and contrast (warm and cold, soft and crisp, rich and sharp) keeps it from feeling like leftovers |
| Salad bowl | Leaves or a small amount of grain, a generous protein, sturdy vegetables, crunch, dressing at the table | Feels light but fills, because protein and fibre are high |
| Protein soup | Legume body, tofu, paneer or soya for more protein, vegetables, an acid at the end, a topping with texture | One pot, keeps well, and the topping stops it being monotonous |

Common formula in the sources: base, protein, vegetables, sauce, then crunch. America's Test Kitchen favours roughly equal base and toppings. Harvard's plate model puts vegetables and fruit at about half, with a quarter each of whole grain and protein.

Protein in vegetarian dinners usually needs two sources. One cup of beans alone rarely reaches 25 g inside 700 kcal, so these recipes pair a legume with tofu, tempeh, soybeans, edamame, paneer, soya chunks or yoghurt. CNF's extra-firm tofu is lower in protein (8.2 g per 100 g) than many packs on the shelf, so computed protein is conservative.

## Targets used

Per serving, computed by `pnpm validate`: protein at least 25 g, fibre at least 8 g, 400 to 700 kcal.

## Food safety points applied

- Cooked rice: chill within 1 hour, eat within 24 hours, reheat once until steaming. Rice dinners have `fridge_days: 1`.
- Other leftovers and soups: refrigerate within 2 hours, eat within 3 to 4 days, reheat to 74°C. Recipes use 3 days or fewer.
- Kidney beans: soak, then cook until fully soft with hard boiling or pressure. Never only on low heat or in a slow cooker.
- Sprouts: cooked thoroughly in every new recipe.
- Quick pickles are not canned: refrigerated, covered in brine, at most 10 days here (guidance is about 2 weeks).
- Opened tofu keeps about 3 to 5 days.
- Fava beans can cause a serious reaction in people with G6PD deficiency; the existing fava soup step now says so.

Legume pressure-cooker times and whistle counts follow the repo's `data/techniques/pressure-cooker-basics.md` and `cook-legumes.md`. Cookers and bean age vary, so every step has a texture cue. Grain water ratios are expressed as item weights, derived from each grain's `cooked_yield`.

## Sources

Ideas and structure:

- https://www.americastestkitchen.com/lessons/articles/1257-anatomy-of-a-grain-bowl?classId=828
- https://www.cooksmarts.com/articles/how-to-make-grain-bowls/
- https://extension.oregonstate.edu/imported-publication/mix-match-grain-bowl
- https://nutritionsource.hsph.harvard.edu/healthy-eating-plate/
- https://cookingforpeanuts.com/high-protein-vegan-soup/
- https://cookieandkate.com/how-to-make-crispy-baked-tofu/
- https://www.budgetbytes.com/baked-tofu/

Food safety and cooking:

- https://www.foodstandards.gov.scot/consumers/food-safety/at-home/rice
- https://www.canada.ca/en/health-canada/services/food-safety-fruits-vegetables/sprouts.html
- https://www.foodsafety.gov/blog/leftovers-gift-keeps-giving
- https://cfaes.osu.edu/news/articles/chow-line-dry-kidney-beans-need-be-boiled
- https://extension.usu.edu/nutrition/research/killer-kidney-beans.php
- https://extension.oregonstate.edu/ask-extension/featured/does-tofu-expire
- https://extension.umn.edu/preserve-your-own-food/pickling-basics
- https://pubs.nmsu.edu/_e/E318/
- https://www.ndsu.edu/agriculture/sites/default/files/2024-04/fn1939.pdf

## Gotchas

- Only the Food Standards Scotland and Health Canada pages were opened and read. The other links were reviewed through search result summaries.
- Dressings with fresh ginger or herbs are kept to short windows (4 to 6 days). No Canadian guidance specific to these was found, so treat the windows as conservative estimates.
- Ingredients with no verifiable CNF, USDA or IFCT entry were left out: gochujang, harissa, chipotle in adobo, vegetarian kimchi, nutritional yeast, rice vinegar (cider vinegar is used).
- Feta and hard Italian cheeses are left out because they are often made with animal rennet.
