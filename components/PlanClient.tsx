"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { changeSide, deletePlan, setSkip, enableShake, getSideOptions, getSwapOptions, regeneratePlan, setPortion, swapSlot, toggleLock } from "@/app/actions";
import type { SideOption, SwapOption } from "@/app/actions";
import { SideSwapSheet, type SideRef } from "@/components/plan/SideSwapSheet";
import { RecipeThumb } from "@/components/RecipeThumb";
import { announcePlanStep, NextSteps } from "@/components/plan/NextSteps";
import { Plate } from "@/components/plan/Plate";
import { ActionToast, type ActionMessage } from "@/components/plan/ActionToast";
import { energyShortKcal, notCounted, type SideView } from "@/lib/plan/meal-amounts";
import { RegenerateButton } from "@/components/plan/RegenerateButton";
import { RenameSheet, RepeatSheet, ShareSheet } from "@/components/plan/PlanSheets";
import { SKIP_LABEL, WeekView } from "@/components/plan/WeekView";
import { PlanRoutinesCard } from "@/components/routines/PlanRoutinesCard";
import type { PlanMilestones } from "@/lib/planner/feasibility-types";
import { splitNotes, type PlanNote } from "@/lib/plan/warnings";
import type { PlanRoutineRow } from "@/lib/routines/view";
import { Sheet } from "@/components/Sheet";
import { CheckIcon, SlidersIcon } from "@/components/icons";
import { Banner, Button, Card, LinkButton, Pill, ProteinBar, SearchField, Segmented, SortMenu } from "@/components/ui";
import { filterPickRecipes, PICK_DEFAULT, PICK_SORTS, PICK_TIMES, pickIsFiltered } from "@/lib/filters/lists";
import type { PickSort, PickTime } from "@/lib/filters/lists";
import { SLOT_LABEL } from "@/lib/format";
import { inSlotOrder, SLOT_ORDER } from "@/lib/planner/slot-order";
import { onRovingKeyDown } from "@/lib/ui/roving";
import { portionText } from "@/lib/nutrition/portion";
import { usePlanSheet } from "@/lib/hooks/use-plan-sheet";
import type { ServingUnit } from "@/lib/schemas";
import dynamic from "next/dynamic";

export interface PlanSlotView {
  id: number;
  date: string;
  slot: string;
  recipeSlug: string;
  recipeName: string;
  proteinG: number;
  kcal: number;
  activeMin: number;
  locked: boolean;
  servings: Record<string, number>;
  image: string | null;
  thumbs: string[];
  dense: boolean;
  lowSugar: boolean;
  light: boolean;
  leftover: boolean;
  /** Approximate plate weight of one recipe serving. */
  servingG: number;
  unit: ServingUnit | null;
  /** Set when nobody is cooking this meal. */
  skip?: "skipped" | "out" | null;
  /** Why the planner chose it. */
  reasons?: readonly string[];
  /** Breads, grains and accompaniments on the same plate. */
  sides?: SideView[];
  /** A one-dish dinner, planned without sides; one can be added by hand. */
  completeDinner?: boolean;
  /** Something on the plate does not fit a diet switch: a locked meal chosen before the switch was turned on. */
  offDiet?: boolean;
}

/** Above this many make-ahead minutes in a week the plan says so. */
const MAKE_AHEAD_WEEK_WARN_MIN = 90;

type EditResult = { ok: boolean; error?: string };

/**
 * Hands the plan screen a plan that lives on the device instead of in the household. The edits are local functions
 * that return at once; the screen shows what the parent passes back in `PlanProps`.
 */
export interface DraftBindings {
  swapOptions: (slot: PlanSlotView) => SwapOption[];
  swap: (slot: PlanSlotView, recipeSlug: string) => EditResult;
  lock: (slot: PlanSlotView, locked: boolean) => EditResult;
  portion: (slot: PlanSlotView, personId: number, servings: number) => EditResult;
  /** `side` null lists what can be added. */
  sideOptions: (slot: PlanSlotView, side: string | null) => SideOption[];
  /** `next` null removes the side; `side` null adds one. */
  side: (slot: PlanSlotView, side: string | null, next: string | null) => EditResult;
  addShake: () => EditResult;
  /** Shown above the day strip, for the "on this device only" notice. */
  banner: ReactNode;
  /** Replaces the "This plan" card. */
  actions: ReactNode;
}

export interface PlanProps {
  /** Present for a plan drafted on the device. Everything else comes from the props below. */
  draft?: DraftBindings;
  /** Hands-on minutes of make-ahead parts across the week; 0 hides the line. */
  makeAheadWeekMin: number;
  planId: number;
  dates: { iso: string; short: string; long: string; dayNum: string }[];
  startIndex: number;
  mealTypes: string[];
  people: { id: number; name: string; target: number }[];
  days: { date: string; personId: number; proteinG: number; kcal: number; energyTargetKcal?: number; energyFloorKcal?: number }[];
  slots: PlanSlotView[];
  allRecipes: { slug: string; name: string; proteinG: number; activeMin: number; slots: string[] }[];
  /** The household's name for the plan, if it has one. */
  name?: string | null;
  /** The first day offered when the plan is repeated. */
  repeatStart?: string;
  /** What the plan could not do, in sentences. */
  notes?: PlanNote[];
  /** Every day of the plan is past, so there is nothing left to get ready. */
  ended?: boolean;
  /** The two below are absent for a plan drafted on the device. */
  /** Routines this plan was made with, ready to show. */
  routines?: PlanRoutineRow[];
  /** Which of the three after-plan steps are done. */
  milestones?: PlanMilestones;
}

const SheetView = dynamic(() => import("./SheetView").then((m) => m.SheetView), { ssr: false, loading: () => <p className="px-4 pt-4 text-sm text-muted">Loading the spreadsheet...</p> });

export function PlanClient(p: PlanProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [day, setDay] = useState(p.startIndex);
  const [view, setView] = useState<"week" | "day" | "sheet">("week");
  const [mealId, setMealId] = useState<number | null>(null);
  const [panel, setPanel] = useState<"share" | "rename" | "repeat" | null>(null);
  const [swapFor, setSwapFor] = useState<PlanSlotView | null>(null);
  const [portionFor, setPortionFor] = useState<PlanSlotView | null>(null);
  const [sideFor, setSideFor] = useState<SideRef | null>(null);
  /** The side waiting for a second tap before it is removed. */
  const [removing, setRemoving] = useState<string | null>(null);
  const [swapFailed, setSwapFailed] = useState(false);
  const [options, setOptions] = useState<SwapOption[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [q, setQ] = useState("");
  const [swapTime, setSwapTime] = useState<PickTime>("any");
  const [swapSort, setSwapSort] = useState<PickSort>("protein");
  const [message, setMessage] = useState<ActionMessage | null>(null);
  const dismiss = useCallback(() => setMessage(null), []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const tabsRef = useRef<HTMLDivElement>(null);
  // Props are new after every refresh, so an open spreadsheet follows a regenerated plan.
  const { sheet, failed: sheetFailed, retry: retrySheet } = usePlanSheet(p.planId, view === "sheet" || panel === "share", p.slots);

  const current = p.dates[day] ?? p.dates[0]!;
  const todays = p.slots.filter((s) => s.date === current.iso);
  const order: readonly string[] = SLOT_ORDER;
  const sorted = [...todays].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  const columns = inSlotOrder(p.mealTypes);
  const shakeOn = p.mealTypes.includes("shake");
  const leftOut = todays.filter((s) => s.skip).length;
  const locked = p.slots.filter((s) => s.locked && !s.skip).length;
  const replaceable = p.slots.filter((s) => !s.locked && !s.skip).length;
  // A dialog covers the page, so an error raised from one is shown inside it.
  const sheetOpen = mealId !== null || !!swapFor || !!portionFor || !!sideFor;
  const sheetError = message?.tone === "bad" ? <Banner tone="bad">{message.text}</Banner> : null;

  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [day]);

  function run(fn: () => Promise<EditResult>, success?: string, reviewed = false) {
    setMessage(null);
    start(async () => {
      // A server action that never gets through rejects; without this it would replace the page with the error screen.
      const res = await fn().catch(() => ({ ok: false, error: "Could not reach the server. Check your connection and try again." }) as EditResult);
      if (!res.ok) setMessage({ tone: "bad", text: res.error ?? "Something went wrong" });
      else {
        if (success) setMessage({ tone: "ok", text: success });
        if (p.draft) return;
        // A swap or a lock means the person is looking through the plan: count the review step as done.
        if (reviewed) announcePlanStep(p.planId, "reviewed");
        router.refresh();
      }
    });
  }
  const local = async (edit: () => EditResult): Promise<EditResult> => edit();

  function openSwap(slot: PlanSlotView) {
    setSwapFor(slot);
    setOptions(null);
    setShowAll(false);
    setQ("");
    setSwapTime("any");
    setSwapSort("protein");
    loadSwaps(slot);
  }

  function loadSwaps(slot: PlanSlotView) {
    setSwapFailed(false);
    setOptions(null);
    if (p.draft) setOptions(p.draft.swapOptions(slot));
    else getSwapOptions(p.planId, slot.id).then((r) => (r.ok ? setOptions(r.options) : setSwapFailed(true)), () => setSwapFailed(true));
  }

  async function loadSides(side: SideRef): Promise<SideOption[] | null> {
    const slot = p.slots.find((x) => x.id === side.slotId);
    if (!slot) return null;
    if (p.draft) return p.draft.sideOptions(slot, side.slug);
    const r = await getSideOptions(p.planId, side.slotId, side.slug);
    return r.ok ? r.options : null;
  }

  function editSide(side: SideRef, next: string | null, done: string, after: () => void) {
    const slot = p.slots.find((x) => x.id === side.slotId);
    if (!slot) return;
    run(async () => {
      const r = p.draft ? p.draft.side(slot, side.slug, next) : await changeSide(p.planId, side.slotId, side.slug, next);
      if (r.ok) after();
      return r;
    }, done, true);
  }

  const openMeal = (id: number | null) => { setRemoving(null); setMealId(id); };

  /** Swap and remove, under each side in the meal sheet. A locked meal keeps its sides. */
  const sideControls = (slot: PlanSlotView) => slot.locked ? undefined : function controls(side: SideView) {
    const ref = { slotId: slot.id, slug: side.slug, name: side.name };
    return removing === side.slug ? (
      <div role="alertdialog" aria-label={`Confirm removing ${side.name}`} className="mt-2 space-y-2">
        <p className="font-semibold">Remove {side.name}? {slot.completeDinner ? "You can add a side again afterwards." : "It cannot be added back to this meal."}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="danger" loading={pending} onClick={() => editSide(ref, null, `${side.name} removed.`, () => setRemoving(null))}>Remove</Button>
          <Button variant="secondary" disabled={pending} onClick={() => setRemoving(null)}>Keep it</Button>
        </div>
      </div>
    ) : (
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" aria-label={`Swap side: ${side.name}`} disabled={pending} onClick={() => { openMeal(null); setSideFor(ref); }}>Swap side</Button>
        <Button variant="ghost" size="sm" aria-label={`Remove side: ${side.name}`} disabled={pending} onClick={() => setRemoving(side.slug)}>Remove side</Button>
      </div>
    );
  };

  const gaps = p.people
    .map((person) => {
      const d = p.days.find((x) => x.date === current.iso && x.personId === person.id);
      return d ? { person, gap: Math.round(person.target - d.proteinG) } : null;
    })
    // A day with a meal left out on purpose is not short of anything.
    .filter((x): x is { person: PlanProps["people"][number]; gap: number } => !!x && x.gap >= 5 && !todays.some((s) => s.skip));

  const lowEnergy = todays.some((s) => s.skip) ? [] : p.people.flatMap((person) => {
    const gap = energyShortKcal(p.days.find((x) => x.date === current.iso && x.personId === person.id));
    return gap ? [{ person, gap }] : [];
  });
  const recipeHref = (slug: string) => (p.draft ? `/recipes/${slug}` : `/recipes/${slug}?plan=${p.planId}`);

  const lowestSwappable = [...sorted].filter((s) => !s.locked && !s.skip).sort((a, b) => a.proteinG - b.proteinG)[0];
  const forSlot = useMemo(() => p.allRecipes.filter((r) => swapFor && r.slots.includes(swapFor.slot)), [p.allRecipes, swapFor]);
  const swapState = { ...PICK_DEFAULT, q, time: swapTime, sort: swapSort };
  const allForSlot = useMemo(
    () => filterPickRecipes(forSlot, { ...PICK_DEFAULT, q, time: swapTime, sort: swapSort }),
    [forSlot, q, swapTime, swapSort],
  );

  const meal = p.slots.find((s) => s.id === mealId) ?? null;
  const range = p.dates.length > 1 ? `${p.dates[0]!.long} to ${p.dates[p.dates.length - 1]!.long}` : p.dates[0]!.long;
  const title = view === "day" ? current.long : view === "sheet" ? "Spreadsheet" : p.name || (p.dates.length > 7 ? "Your plan" : "Your week");

  function setSkipped(slot: PlanSlotView, skip: "skipped" | "out" | null) {
    run(async () => { const r = await setSkip(p.planId, slot.id, skip); if (r.ok) setMealId(null); return r; }, skip ? `${slot.recipeName} is off the plan and the grocery list.` : `${slot.recipeName} is back on the plan.`, true);
  }
  const toggleLockOf = (slot: PlanSlotView) => run(() => (p.draft ? local(() => p.draft!.lock(slot, !slot.locked)) : toggleLock(p.planId, slot.id, !slot.locked)), undefined, true);


  /** Plan-level actions: Groceries is the main one, the rest are secondary, and Delete is set apart and confirmed. */
  const actions = p.draft ? p.draft.actions : (
    <Card className="space-y-3">
      <h2 className="text-base font-semibold">This plan</h2>
      <LinkButton href={`/groceries?plan=${p.planId}`} size="lg" className="w-full">Groceries</LinkButton>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <LinkButton href={`/plan/${p.planId}/prep`} variant="secondary" className="sm:col-span-2 lg:col-span-1 xl:col-span-2">Prep guide</LinkButton>
        <RegenerateButton pending={pending} replaced={replaceable} locked={locked} onConfirm={() => run(() => regeneratePlan(p.planId), "New plan made. Locked meals were kept.")} />
        <LinkButton href="/plan/new" variant="secondary">New plan</LinkButton>
        <Button variant="secondary" onClick={() => setPanel("repeat")}>Repeat this plan</Button>
        <Button variant="secondary" onClick={() => setPanel("rename")}>{p.name ? "Rename" : "Name this plan"}</Button>
        <LinkButton href="/plans" variant="secondary" className="sm:col-span-2 lg:col-span-1 xl:col-span-2">All plans</LinkButton>
      </div>
      <div className="border-t border-line pt-3">
        {confirmDelete ? (
          <div className="space-y-2" role="alertdialog" aria-label="Confirm delete plan">
            <p className="text-sm font-semibold text-bad">Delete this plan and its grocery ticks? This cannot be undone.</p>
            <div className="flex gap-2">
              <Button variant="danger" loading={pending} onClick={() => run(async () => { const r = await deletePlan(p.planId); if (r.ok) router.push("/"); return r; })}>Delete plan</Button>
              <Button variant="secondary" disabled={pending} onClick={() => setConfirmDelete(false)}>Keep it</Button>
            </div>
          </div>
        ) : (
          <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>Delete plan</Button>
        )}
      </div>
    </Card>
  );

  const routinesCard = p.draft ? null : <PlanRoutinesCard rows={p.routines!} people={p.people.map((x) => ({ id: x.id, name: x.name }))} />;

  const { problems, rest } = splitNotes(p.notes ?? []);
  const list = (texts: string[]) => <ul className="list-disc space-y-0.5 pl-5">{texts.map((n) => <li key={n}>{n}</li>)}</ul>;
  /** Everything about the plan as a whole, as opposed to its meals. */
  const guidance = (
    <>
      {p.makeAheadWeekMin > 0 ? (
        <p className={`px-4 pt-2 text-sm ${p.makeAheadWeekMin > MAKE_AHEAD_WEEK_WARN_MIN ? "font-semibold text-warn" : "text-muted"}`}>
          Make-ahead work this week: about {p.makeAheadWeekMin} min, done on your prep day{p.makeAheadWeekMin > MAKE_AHEAD_WEEK_WARN_MIN ? ". That is a lot for one session; swap a meal or buy a part." : "."}
        </p>
      ) : null}
      {p.draft || p.ended || view === "sheet" ? null : <NextSteps planId={p.planId} milestones={p.milestones!} className="mx-4 mt-4" />}
      {view === "sheet" ? null : (
        <>
          {problems ? <div className="px-4 pt-3"><Banner tone="warn" title={problems.title}>{list(problems.texts)}</Banner></div> : null}
          {rest.length ? <div className="px-4 pt-3"><Banner tone="info" title="Worth knowing">{list(rest)}</Banner></div> : null}
        </>
      )}
    </>
  );

  return (
    <fieldset disabled={!hydrated} className="min-w-0 pb-6">
      {p.draft ? <div className="px-4 pt-3">{p.draft.banner}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight [overflow-wrap:anywhere]">{title}</h1>
          {view === "day" ? null : <p className="text-sm text-muted">{range}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.draft ? null : <Button variant="secondary" onClick={() => setPanel("share")}>Print or share</Button>}
          <Segmented value={view} onChange={setView} label="View" options={[{ value: "week", label: "Week" }, { value: "day", label: "Day" }, ...(p.draft ? [] : [{ value: "sheet" as const, label: "Sheet", wideOnly: true }])]} />
        </div>
      </div>

      {view === "day" ? null : guidance}

      {/* Date strip */}
      {view !== "day" ? null : <div ref={tabsRef} role="tablist" aria-label="Days" onKeyDown={(e) => onRovingKeyDown(e, "tab")} className={`sticky top-14 z-10 border-b border-line bg-bg/95 py-2 backdrop-blur lg:top-0 lg:px-4 ${p.dates.length <= 14 ? "grid grid-cols-7 gap-1 px-2" : "flex gap-1.5 overflow-x-auto px-3"}`}>
        {p.dates.map((d, i) => {
          const on = i === day;
          return (
            <button key={d.iso} role="tab" type="button" aria-selected={i === day} tabIndex={on ? 0 : -1} onClick={() => setDay(i)}
              className={`flex min-h-14 flex-col items-center justify-center rounded-control border text-sm transition-colors ${p.dates.length <= 14 ? "min-w-0 px-0.5" : "min-w-14 shrink-0 px-2 lg:min-w-16"} ${on ? "border-primary bg-primarysoft font-semibold text-primary" : "border-strong bg-surface hover:bg-surface2"}`}>
              <span>{d.short}</span>
              <span className="font-display text-lg font-semibold tabular-nums leading-tight">{d.dayNum}</span>
            </button>
          );
        })}
      </div>}

      {view === "sheet" ? (
        sheet ? <SheetView planId={p.planId} plan={sheet} />
        : sheetFailed ? (
          <div className="space-y-2 px-4 pt-4" role="alert">
            <p className="text-sm text-bad">The spreadsheet could not be loaded.</p>
            <Button variant="secondary" size="sm" onClick={retrySheet}>Try again</Button>
          </div>
        ) : <p className="px-4 pt-4 text-sm text-muted">Loading the spreadsheet...</p>
      ) : view === "week" ? (
        <WeekView dates={p.dates} slots={p.slots} days={p.days} people={p.people} columns={columns} onOpen={(slot) => openMeal(slot.id)} onDay={(i) => { setDay(i); setView("day"); window.scrollTo({ top: 0 }); }} />
      ) : (
        <div className="space-y-4 px-4 pt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-6 lg:space-y-0 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <aside aria-label="Protein and energy today" className="space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
            <Card className="space-y-4">
              <h2 className="text-base font-semibold">Protein and energy today</h2>
              {p.people.map((person) => {
                const d = p.days.find((x) => x.date === current.iso && x.personId === person.id);
                const prot = d?.proteinG ?? 0;
                return (
                  <div key={person.id} className="space-y-2">
                    <div>
                      {p.people.length > 1 ? <p className="text-sm text-muted">{person.name}</p> : null}
                      <p className="font-display text-4xl font-bold tabular-nums leading-none">{Math.round(prot)}<span className="ml-1 text-base font-medium text-muted">of {Math.round(person.target)} g protein</span></p>
                      <p className="mt-1 text-sm text-muted tabular-nums">
                        {Math.round(d?.kcal ?? 0)} kcal{d?.energyTargetKcal ? ` of about ${d.energyTargetKcal}` : ""}
                        {energyShortKcal(d) && !todays.some((s) => s.skip) ? <span className="font-semibold text-warn"> · low</span> : null}
                      </p>
                    </div>
                    <ProteinBar value={prot} target={person.target} label={p.people.length > 1 ? person.name : "Protein today"} caption="Protein" note={leftOut ? notCounted(leftOut) : undefined} />
                  </div>
                );
              })}
            </Card>

            {gaps.length ? (
              <Banner tone="warn" title={gaps.map((g) => `${g.person.name} is ${g.gap} g under target`).join(". ") + "."}>
                <p>{shakeOn ? "Swap a meal for a higher-protein one." : "Swap a meal for a higher-protein one, or turn on a daily shake."}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {lowestSwappable ? <Button variant="secondary" size="sm" onClick={() => openSwap(lowestSwappable)}>Show swaps</Button> : null}
                  {!shakeOn ? <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => (p.draft ? local(() => p.draft!.addShake()) : enableShake(p.planId)), "Daily shake added. Locked meals were kept.")}>Add shake</Button> : null}
                </div>
              </Banner>
            ) : null}

            {lowEnergy.length ? (
              <Banner tone="warn" title={lowEnergy.map((g) => `${g.person.name} is ${g.gap} kcal short on energy`).join(". ") + "."}>
                <p>Add a snack, raise a portion, or swap in a fuller meal.</p>
              </Banner>
            ) : null}

            <div className="hidden space-y-4 lg:block"><div data-print="hide">{actions}</div>{routinesCard}</div>
          </aside>

          <ul className="grid content-start gap-3 md:grid-cols-2 lg:col-start-1 lg:row-start-1">
            {sorted.map((s) => (
              <li key={s.id} className={`flex flex-col overflow-hidden rounded-card border bg-surface ${s.locked ? "border-primary/60" : "border-line"}`}>
                <div className="flex gap-3 p-3 md:flex-1 md:flex-col md:p-0">
                  <RecipeThumb image={s.image} thumbs={s.thumbs} label={SLOT_LABEL[s.slot] ?? s.slot} className="aspect-[4/3] w-24 shrink-0 rounded-control md:aspect-[16/9] md:w-full md:rounded-none" />
                  <div className="min-w-0 flex-1 md:px-4 md:pb-3">
                    <p className="text-sm font-semibold text-primary">{SLOT_LABEL[s.slot]}</p>
                    <Link href={p.draft ? `/recipes/${s.recipeSlug}` : `/recipes/${s.recipeSlug}?plan=${p.planId}`} className="flex min-h-11 items-center text-lg font-semibold leading-snug hover:underline">{s.recipeName}</Link>
                    {s.leftover || s.skip ? null : <p className="text-sm text-muted">{s.activeMin} min hands-on</p>}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {s.offDiet ? <Pill tone="bad">Not in your diet</Pill> : null}
                      {s.skip ? <Pill tone="warn">{SKIP_LABEL[s.skip]}</Pill> : null}
                      {s.leftover ? <Pill tone="warn">Leftover, no cooking</Pill> : null}
                      {s.dense ? <Pill tone="ok">Nutrient-dense</Pill> : null}
                      {s.light ? <Pill tone="info">Light</Pill> : null}
                      {s.lowSugar ? <Pill tone="info">Low sugar</Pill> : null}
                    </div>
                  </div>
                </div>
                <div className="border-t border-line p-3 md:px-4">{s.skip ? <p className="text-sm text-muted">Not counted in protein or energy.</p> : <Plate meal={s} people={p.people} recipeHref={recipeHref} />}</div>
                <div className="flex gap-2 border-t border-line p-2">
                  {s.skip ? <Button variant="secondary" size="sm" className="flex-1" disabled={pending} onClick={() => setSkipped(s, null)}>Cook it after all</Button> : (
                    <>
                      <Button variant="secondary" size="sm" className="flex-1" disabled={s.locked} onClick={() => openSwap(s)}>Swap</Button>
                      <Button variant="secondary" size="sm" className="flex-1" onClick={() => setPortionFor(s)}><SlidersIcon className="size-4 max-sm:hidden" />Portions</Button>
                      <Button variant="secondary" size="sm" className={`flex-1 ${s.locked ? "border-primary bg-primarysoft text-primary" : ""}`} aria-pressed={s.locked} disabled={pending} onClick={() => toggleLockOf(s)}>
                        {s.locked ? <CheckIcon className="size-4" /> : null}{s.locked ? "Locked" : "Lock"}
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`More for ${s.recipeName}`} onClick={() => openMeal(s.id)}>More</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
            {sorted.length === 0 ? <li className="rounded-card border border-dashed border-line p-6 text-center text-muted md:col-span-2">No meals this day.</li> : null}
          </ul>
        </div>
      )}

      {/* In the day view the day comes first: on a phone these would fill the first screen. */}
      {view === "day" ? <div className="pt-1">{guidance}</div> : null}

      <div className={`mt-6 space-y-4 px-4 ${view === "day" ? "lg:hidden" : "lg:max-w-md"}`}><div data-print="hide">{actions}</div>{routinesCard}</div>

      {/* Everything that can be done to one meal */}
      <Sheet open={!!meal} onClose={() => openMeal(null)} title="Meal">
        {meal ? (
          <div className="space-y-3 p-4">
            {sheetError}
            <div>
              <p className="text-sm font-semibold text-primary">{SLOT_LABEL[meal.slot]}, {p.dates.find((d) => d.iso === meal.date)?.long}</p>
              <Link href={p.draft ? `/recipes/${meal.recipeSlug}` : `/recipes/${meal.recipeSlug}?plan=${p.planId}`} className="flex min-h-11 items-center text-lg font-semibold leading-snug hover:underline">{meal.recipeName}</Link>
              {meal.skip || meal.leftover ? null : <p className="text-sm text-muted">{meal.activeMin} min hands-on</p>}
              {meal.offDiet ? <p className="mt-1 text-sm font-semibold text-bad">Not in your diet. Swap it, or turn the switch off.</p> : null}
              {meal.skip ? <p className="mt-1 text-sm font-semibold">{SKIP_LABEL[meal.skip]}. It is not counted in protein or energy, and is not on the grocery list or in the prep guide.</p> : null}
              {meal.leftover ? <p className="mt-1 text-sm text-muted">Leftover, no cooking</p> : null}
              {!meal.skip && meal.reasons?.length ? <p className="mt-1 text-sm text-muted">Why it is here: {meal.reasons.join(", ")}.</p> : null}
              {meal.locked && !meal.skip && meal.sides?.length ? <p className="mt-1 text-sm text-muted">Unlock this meal to change its sides.</p> : null}
              {meal.skip ? null : <div className="mt-2"><Plate meal={meal} people={p.people} recipeHref={recipeHref} sideActions={sideControls(meal)} /></div>}
              {meal.completeDinner && !meal.skip && !meal.sides?.length ? (
                <div className="mt-2 space-y-2">
                  <p className="text-sm text-muted">{meal.locked ? "This is the whole dinner. Unlock it to add a side." : "This is the whole dinner. No side is planned with it."}</p>
                  {meal.locked ? null : <Button variant="secondary" className="w-full" disabled={pending} onClick={() => { openMeal(null); setSideFor({ slotId: meal.id, slug: null, name: meal.recipeName }); }}>Add a side</Button>}
                </div>
              ) : null}
            </div>
            {meal.skip ? (
              <Button className="w-full" disabled={pending} onClick={() => setSkipped(meal, null)}>Cook it after all</Button>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Button variant="secondary" disabled={meal.locked} onClick={() => { setMealId(null); openSwap(meal); }}>Swap</Button>
                  <Button variant="secondary" onClick={() => { setMealId(null); setPortionFor(meal); }}>Portions</Button>
                  <Button variant="secondary" aria-pressed={meal.locked} disabled={pending} onClick={() => toggleLockOf(meal)}>{meal.locked ? "Unlock" : "Lock"}</Button>
                </div>
                {p.draft ? null : (
                  <div className="grid grid-cols-2 gap-2 border-t border-line pt-3">
                    <Button variant="ghost" disabled={pending} onClick={() => setSkipped(meal, "skipped")}>Skip this meal</Button>
                    <Button variant="ghost" disabled={pending} onClick={() => setSkipped(meal, "out")}>Eating out</Button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </Sheet>

      {p.draft ? null : (
        <>
          <ShareSheet open={panel === "share"} onClose={() => setPanel(null)} planId={p.planId} name={p.name ?? null} people={p.people} weeks={Math.ceil(p.dates.length / 7)} plan={sheet} planFailed={sheetFailed} onRetry={retrySheet} />
          <RenameSheet open={panel === "rename"} onClose={() => setPanel(null)} planId={p.planId} name={p.name ?? null} onSaved={() => router.refresh()} />
          <RepeatSheet open={panel === "repeat"} onClose={() => setPanel(null)} planId={p.planId} suggestedStart={p.repeatStart ?? ""} onCopied={(id) => { setPanel(null); router.push(`/plan/${id}`); }} />
        </>
      )}

      {/* Swap sheet */}
      <Sheet open={!!swapFor} onClose={() => setSwapFor(null)} title="Swap meal">
        {swapFor ? (
          <div className="p-4">
            {sheetError}
            <p className="text-sm text-muted">{SLOT_LABEL[swapFor.slot]}, now: <strong className="text-fg">{swapFor.recipeName}</strong> ({Math.round(swapFor.proteinG)} g protein per serving)</p>
            {swapFor.reasons?.length ? <p className="text-sm text-muted">Why it is here: {swapFor.reasons.join(", ")}.</p> : null}
            {!showAll ? (
              <>
                <ul className="mt-3 space-y-2" aria-busy={options === null && !swapFailed}>
                  {options === null && !swapFailed ? <li className="p-4 text-center text-muted">Finding good swaps…</li> : null}
                  {swapFailed ? (
                    <li role="alert" className="space-y-2">
                      <p className="text-sm text-bad">Suggestions could not be loaded. Check your connection and try again.</p>
                      <Button variant="secondary" size="sm" onClick={() => loadSwaps(swapFor)}>Try again</Button>
                    </li>
                  ) : null}
                  {options?.length === 0 ? <li className="rounded-card border border-dashed border-line p-4 text-center text-muted">No close matches. Choose any recipe below.</li> : null}
                  {options?.map((o) => (
                    <li key={o.slug} className="rounded-card border border-strong p-3">
                      <p className="text-base font-semibold">{o.name}</p>
                      <p className="text-sm text-muted tabular-nums">Per serving: {Math.round(o.proteinG)} g protein · {Math.round(o.kcal)} kcal · {o.reason}</p>
                      <Button className="mt-2 w-full" disabled={pending} onClick={() => run(async () => { const r = p.draft ? p.draft.swap(swapFor, o.slug) : await swapSlot(p.planId, swapFor.id, o.slug); if (r.ok) setSwapFor(null); return r; }, `Swapped to ${o.name}.`, true)}>Pick this</Button>
                    </li>
                  ))}
                </ul>
                <Button variant="secondary" className="mt-3 w-full" onClick={() => setShowAll(true)}>Choose any recipe</Button>
              </>
            ) : (
              <>
                <div className="mt-3 space-y-3">
                  <SearchField id="swap-q" label="Search recipes" value={q} onChange={setQ} placeholder="Search recipes" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Segmented<PickTime> value={swapTime} onChange={setSwapTime} label="Active cooking time" options={PICK_TIMES} />
                    <SortMenu value={swapSort} onChange={(v) => setSwapSort(v as PickSort)} options={PICK_SORTS} />
                  </div>
                  <p className="flex items-center gap-3 text-sm text-muted" aria-live="polite">
                    <span>{allForSlot.length} of {forSlot.length} {SLOT_LABEL[swapFor.slot]?.toLowerCase() ?? "meal"} recipes. Protein is per serving.</span>
                    {pickIsFiltered(swapState, true) ? <button type="button" onClick={() => { setQ(""); setSwapTime("any"); }} className="min-h-11 font-semibold text-primary underline-offset-2 hover:underline lg:pointer-fine:min-h-9">Clear filters</button> : null}
                  </p>
                </div>
                <ul className="mt-1 divide-y divide-line">
                  {allForSlot.map((r) => (
                    <li key={r.slug}>
                      <button type="button" disabled={pending} onClick={() => run(async () => { const res = p.draft ? p.draft.swap(swapFor, r.slug) : await swapSlot(p.planId, swapFor.id, r.slug); if (res.ok) setSwapFor(null); return res; }, `Swapped to ${r.name}.`, true)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left">
                        <span className="font-medium">{r.name}</span>
                        <span className="shrink-0 text-sm text-muted tabular-nums">{Math.round(r.proteinG)} g · {r.activeMin} min</span>
                      </button>
                    </li>
                  ))}
                  {allForSlot.length === 0 ? <li className="p-4 text-center text-muted">Nothing matches. Clear a filter to see more.</li> : null}
                </ul>
                <Button variant="ghost" className="mt-2 w-full" onClick={() => setShowAll(false)}>Back to suggestions</Button>
              </>
            )}
          </div>
        ) : null}
      </Sheet>

      <SideSwapSheet side={sideFor} onClose={() => setSideFor(null)} load={loadSides} pending={pending} error={sheetError}
        onPick={(side, o) => editSide(side, o.slug, side.slug === null ? `${o.name} added.` : `Swapped to ${o.name}.`, () => setSideFor(null))} />

      {/* Portions sheet */}
      <Sheet open={!!portionFor} onClose={() => setPortionFor(null)} title="Portions">
        {portionFor ? (
          <div className="space-y-4 p-4">
            {sheetError}
            <p className="text-sm text-muted">{portionFor.recipeName}. One recipe is cooked once; each person eats their own portion.{portionFor.sides?.length ? " Sides keep their own portions." : ""}</p>
            {p.people.map((person) => {
              const cur = p.slots.find((x) => x.id === portionFor.id)?.servings[String(person.id)] ?? 0;
              return (
                <div key={person.id} className="flex items-center justify-between gap-3">
                  <span className="text-base font-semibold">{person.name}</span>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label={`Fewer servings for ${person.name}`} disabled={pending || cur <= 0.25} onClick={() => run(() => (p.draft ? local(() => p.draft!.portion(portionFor, person.id, cur - 0.25)) : setPortion(p.planId, portionFor.id, person.id, cur - 0.25)))} className="size-11 rounded-control border border-strong text-xl font-semibold hover:bg-surface2 disabled:opacity-40">−</button>
                    <span className="w-28 text-center leading-tight" aria-live="polite">
                      <span className="block text-lg font-semibold">{portionText(cur, portionFor.servingG, portionFor.unit).amount}</span>
                      <span className="block text-xs text-muted">{portionText(cur, portionFor.servingG, portionFor.unit).detail}</span>
                    </span>
                    <button type="button" aria-label={`More servings for ${person.name}`} disabled={pending || cur >= 4} onClick={() => run(() => (p.draft ? local(() => p.draft!.portion(portionFor, person.id, cur + 0.25)) : setPortion(p.planId, portionFor.id, person.id, cur + 0.25)))} className="size-11 rounded-control border border-strong text-xl font-semibold hover:bg-surface2 disabled:opacity-40">+</button>
                  </div>
                </div>
              );
            })}
            <Button className="w-full" onClick={() => setPortionFor(null)}>Done</Button>
          </div>
        ) : null}
      </Sheet>

      <ActionToast message={sheetOpen && message?.tone === "bad" ? null : message} onDismiss={dismiss} />
    </fieldset>
  );
}
