"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui";

const meals = (n: number) => `${n} ${n === 1 ? "meal" : "meals"}`;

/** Regenerating replaces every unlocked meal and cannot be undone, so it says how many and asks first. */
export function RegenerateButton({ pending = false, replaced, locked, onConfirm }: { pending?: boolean; /** Meals that will be replaced. */ replaced: number; /** Meals that stay because they are locked. */ locked: number; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button variant="secondary" loading={pending} onClick={() => setAsking(true)}>Regenerate</Button>
      <Sheet open={asking} onClose={() => setAsking(false)} title="Regenerate plan">
        <div className="space-y-3 p-4">
          <p className="text-base font-semibold">Replace {meals(replaced)} with new ones? This cannot be undone.</p>
          <p className="text-sm text-muted">Swaps and portions on those meals are lost. {locked ? `${meals(locked)} locked, so ${locked === 1 ? "it stays" : "they stay"}.` : "To keep a meal, lock it first."}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setAsking(false)}>Keep them</Button>
            <Button onClick={() => { setAsking(false); onConfirm(); }}>Replace meals</Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
