"use client";

import { useEffect, useState } from "react";
import { useSetupPending } from "@/components/AccountKind";
import { Card, LinkButton } from "@/components/ui";
import { formatDay } from "@/lib/planner/dates";
import { browserStores, loadAnonDraft, type AnonDraft } from "@/lib/plan/anon-draft";
import { useLocale } from "@/components/household-context";

/**
 * The one thing to do next on the signed-out home: finish setting up, go back to the plan on this device, or make one.
 * The server renders "make a plan"; device storage is only readable after hydration.
 */
export function HomeStart() {
  const locale = useLocale();
  const setupPending = useSetupPending();
  const [draft, setDraft] = useState<AnonDraft | null>(null);
  useEffect(() => {
    const loaded = loadAnonDraft(browserStores(), { now: new Date() });
    if (loaded.status === "ok" || loaded.status === "library-mismatch") setDraft(loaded.draft);
  }, []);

  if (setupPending) {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Finish setting up your profile</h2>
        <p className="mt-1 text-muted">You are signed in. Add your meal profile so plans can be sized and saved.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href="/onboarding" size="lg">Finish setting up</LinkButton>
          <LinkButton href="/recipes" variant="secondary" size="lg">Browse recipes</LinkButton>
        </div>
      </Card>
    );
  }
  if (draft) {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Your plan is on this device</h2>
        <p className="mt-1 text-muted">{formatDay(draft.setup.startDate, locale).long} to {formatDay(draft.setup.endDate, locale).long}. It is not saved to an account yet.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkButton href="/plan/draft" size="lg">Open plan</LinkButton>
          <LinkButton href="/plan/new" variant="secondary" size="lg">Make a new plan</LinkButton>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <h2 className="text-lg font-semibold">Make a plan in about a minute</h2>
      <p className="mt-1 text-muted">Protein and calories are computed from sourced ingredient data. Nothing is saved until you create an account.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <LinkButton href="/plan/new" size="lg">Make a plan</LinkButton>
        <LinkButton href="/recipes" variant="secondary" size="lg">Browse recipes</LinkButton>
      </div>
    </Card>
  );
}
