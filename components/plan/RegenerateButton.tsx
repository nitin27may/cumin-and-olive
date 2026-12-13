"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

/** Regenerating replaces every unlocked meal and cannot be undone, so it asks first. Sits inside the plan action grid. */
export function RegenerateButton({ pending = false, onConfirm }: { pending?: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button variant="secondary" loading={pending} onClick={() => setAsking(true)}>Regenerate</Button>;
  return (
    <div className="space-y-2 rounded-control border border-strong p-3 sm:col-span-2 lg:col-span-1 xl:col-span-2" role="alertdialog" aria-label="Confirm regenerate plan">
      <p className="text-sm font-semibold">Replace every meal that is not locked? Swaps and portions on those meals are lost.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { setAsking(false); onConfirm(); }}>Replace meals</Button>
        <Button variant="secondary" onClick={() => setAsking(false)}>Keep them</Button>
      </div>
    </div>
  );
}
