"use client";

import { useMemo, useState } from "react";
import { IngredientPicker, PrefChip, stateOf, TriState } from "@/components/IngredientPicker";
import type { PickerIngredient, PrefSet, PrefState } from "@/components/IngredientPicker";
import { Banner, Button, Chip, SectionCard, SwitchRow } from "@/components/ui";
import { dietProfileNotes, dietScopeText } from "@/lib/plan/diet-notice";
import { effectiveDiet } from "@/lib/plan/wizard";
import { CUISINE_CHOICE_LABEL, CUISINE_CHOICES, cuisineChoices } from "@/lib/planner/cuisine";
import { DIET_FLAGS, DIET_LABEL } from "@/lib/planner/diet";
import { DISH_STYLE_LABEL, dishStyles, PROTEIN_RICH_DINNER_G } from "@/lib/planner/dinner-style";
import { DISH_STYLES } from "@/lib/schemas";
import { PinSheet } from "./PinSheet";
import type { PinRecipe, StepProps } from "./types";

/** Step 3: what you like and avoid, which cuisines, what dinner should be, the healthy focus, and any recipes you want pinned. */
export function FoodStep({ draft, setDraft, people, ingredients, anchors, recipes, deviceOnly = false }: StepProps & { ingredients: PickerIngredient[]; anchors: { slug: string; label: string }[]; recipes: PinRecipe[]; /** A visitor has no saved profile for a switch to change. */ deviceOnly?: boolean }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  const selected = people.filter((p) => draft.personIds.includes(p.id));
  const anchorPeople = selected.length ? selected : people.slice(0, 1);
  const firstId = anchorPeople[0]?.id ?? 0;
  const diet = effectiveDiet(draft.diet, anchorPeople);
  const profileNotes = deviceOnly ? [] : dietProfileNotes(draft.diet, anchorPeople);
  const scope = deviceOnly ? "Only recipes that fit are planned or offered as swaps." : dietScopeText(anchorPeople);
  const prefs = draft.prefs;
  const nameOf = useMemo(() => new Map(ingredients.map((i) => [i.slug, i.name])), [ingredients]);

  /** The staple rows act on every selected person at once, so one tap covers the household. */
  function setStaple(slug: string, value: PrefState) {
    const next = { ...prefs };
    for (const p of anchorPeople) {
      const prev = next[p.id] ?? { liked: [], avoided: [] };
      const liked = prev.liked.filter((s) => s !== slug);
      const avoided = prev.avoided.filter((s) => s !== slug);
      if (value === "like") liked.push(slug);
      if (value === "avoid") avoided.push(slug);
      next[p.id] = { liked, avoided };
    }
    setDraft({ prefs: next });
  }

  const totalLiked = new Set(anchorPeople.flatMap((p) => prefs[p.id]?.liked ?? [])).size;
  const totalAvoided = new Set(anchorPeople.flatMap((p) => prefs[p.id]?.avoided ?? [])).size;
  const extraLiked = [...new Set(anchorPeople.flatMap((p) => prefs[p.id]?.liked ?? []))].filter((s) => !anchors.some((a) => a.slug === s));
  const extraAvoided = [...new Set(anchorPeople.flatMap((p) => prefs[p.id]?.avoided ?? []))].filter((s) => !anchors.some((a) => a.slug === s));
  const pinnedNames = draft.pinned.map((sl) => recipes.find((r) => r.slug === sl)?.name ?? sl);

  return (
    <div className="space-y-4">
      <SectionCard id="diet" title="Diet" description={scope}>
        <div className="divide-y divide-line">
          {DIET_FLAGS.map((flag) => {
            const holder = anchorPeople.find((p) => p.editable === false && p.diet?.includes(flag));
            return (
              <SwitchRow key={flag} checked={diet.has(flag)} disabled={!!holder} title={DIET_LABEL[flag].title}
                hint={holder ? `On in ${holder.name}'s profile.` : DIET_LABEL[flag].hint}
                onChange={(on) => setDraft({ diet: DIET_FLAGS.filter((f) => (f === flag ? on : diet.has(f))) })} />
            );
          })}
        </div>
        {profileNotes.length ? <div className="mt-3"><Banner tone="warn">{profileNotes.join(" ")} Meals in other plans that do not fit will be marked.</Banner></div> : null}
      </SectionCard>

      <SectionCard id="likes" title="Likes and avoids" description="Staples you cook with. Like the ones you want more of, avoid the ones you will not eat."
        action={<Button variant="secondary" size="sm" onClick={() => setPickerOpen(true)}>All ingredients</Button>}>
        <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
          {anchors.map((a) => (
            <li key={a.slug} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-base font-semibold">{a.label}</span>
              <div className="w-56 max-w-full">
                <TriState name={a.label} labelled value={stateOf(prefs[firstId] ?? { liked: [], avoided: [] }, a.slug)} onChange={(v) => setStaple(a.slug, v)} />
              </div>
            </li>
          ))}
        </ul>
        {extraLiked.length || extraAvoided.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {extraLiked.map((sl) => <PrefChip key={sl} name={nameOf.get(sl) ?? sl} state="like" onClick={() => setPickerOpen(true)} />)}
            {extraAvoided.map((sl) => <PrefChip key={sl} name={nameOf.get(sl) ?? sl} state="avoid" onClick={() => setPickerOpen(true)} />)}
          </div>
        ) : null}
        <p className="mt-3 text-sm text-muted">{totalLiked} liked, {totalAvoided} avoided{selected.length > 1 ? ". Staples apply to everyone selected; use All ingredients to set one person" : ""}.</p>
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard id="health" title="Healthy focus" description="Gentle preferences. Your protein target and the foods you like still come first.">
          <div className="divide-y divide-line">
            <SwitchRow checked={draft.health.nutrientDense} onChange={(v) => setDraft({ health: { ...draft.health, nutrientDense: v } })} title="Nutrient-dense" hint="Favour meals rich in fibre, minerals and vitamins for their calories." />
            <SwitchRow checked={draft.health.lowSugar} onChange={(v) => setDraft({ health: { ...draft.health, lowSugar: v } })} title="Low added sugar" hint="Avoid meals sweetened with sugar, honey, jaggery or dates." />
            <SwitchRow checked={draft.health.light} onChange={(v) => setDraft({ health: { ...draft.health, light: v } })} title="Lighter meals" hint="Favour lower-calorie meals and snacks." />
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard id="cuisine" title="Cuisines" description="Pick any number. None picked means all of them.">
            <div role="group" aria-label="Cuisines" className="flex flex-wrap gap-2">
              {CUISINE_CHOICES.map((choice) => {
                const on = draft.cuisines.includes(choice);
                return (
                  <Chip key={choice} on={on} onClick={() => setDraft({ cuisines: cuisineChoices(on ? draft.cuisines.filter((c) => c !== choice) : [...draft.cuisines, choice]) })}>
                    {CUISINE_CHOICE_LABEL[choice]}
                  </Chip>
                );
              })}
            </div>
            <p className="mt-3 text-sm text-muted">Mediterranean includes Middle Eastern. Where your cuisines have too few recipes for these days, others fill the gap, and the plan says so.</p>
          </SectionCard>

          <SectionCard id="dinner-style" title="Dinner style" description="A bowl or soup is eaten as the whole dinner. None picked means any dinner.">
            <div role="group" aria-label="Dinner style" className="flex flex-wrap gap-2">
              {DISH_STYLES.map((style) => {
                const on = draft.dinnerStyles.includes(style);
                return (
                  <Chip key={style} on={on} onClick={() => setDraft({ dinnerStyles: dishStyles(on ? draft.dinnerStyles.filter((s) => s !== style) : [...draft.dinnerStyles, style]) })}>
                    {DISH_STYLE_LABEL[style]}
                  </Chip>
                );
              })}
            </div>
            <div className="mt-2">
              <SwitchRow checked={draft.proteinRichDinners} onChange={(v) => setDraft({ proteinRichDinners: v })} title="Protein-rich dinners" hint={`The dinner dish has at least ${PROTEIN_RICH_DINNER_G} g protein in a serving.`} />
            </div>
            <p className="mt-2 text-sm text-muted">{draft.meals.includes("dinner") ? "Where too few recipes fit these days, other dinners fill the gap, and the plan says so." : "Dinner is not in this plan, so these choices have no effect."}</p>
          </SectionCard>

          <SectionCard id="pins" title="Pin recipes" description="Pinned recipes are placed once each across the plan.">
            <Button variant="secondary" size="sm" onClick={() => setPinOpen(true)}>{draft.pinned.length ? `${draft.pinned.length} pinned, change` : "Choose recipes"}</Button>
            {pinnedNames.length ? <p className="mt-2 text-sm text-muted">{pinnedNames.join(", ")}</p> : null}
          </SectionCard>
        </div>
      </div>

      <IngredientPicker open={pickerOpen} onClose={() => setPickerOpen(false)} items={ingredients} people={anchorPeople.map((p) => ({ id: p.id, name: p.name }))} prefs={prefs as Record<number, PrefSet>} onChange={(id, next) => setDraft({ prefs: { ...prefs, [id]: next } })} />
      <PinSheet open={pinOpen} onClose={() => setPinOpen(false)} recipes={recipes} pinned={draft.pinned} onChange={(pinned) => setDraft({ pinned })} />
    </div>
  );
}
