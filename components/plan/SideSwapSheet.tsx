"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SideOption } from "@/app/actions";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui";

export interface SideRef {
  slotId: number;
  /** The side being replaced, or null when one is being added. */
  slug: string | null;
  name: string;
}

/** What could go on the plate instead of one side, or beside a dinner that has none. `load` rejects or returns null when the list cannot be fetched. */
export function SideSwapSheet({ side, onClose, load, onPick, pending, error }: {
  side: SideRef | null; onClose: () => void; load: (side: SideRef) => Promise<SideOption[] | null>;
  onPick: (side: SideRef, option: SideOption) => void; pending: boolean; error: ReactNode;
}) {
  return (
    <Sheet open={!!side} onClose={onClose} title={side?.slug === null ? "Add a side" : "Swap side"}>
      {side ? (
        <div className="p-4">
          {error}
          <p className="text-sm text-muted">{side.slug === null ? <>Beside <strong className="text-fg">{side.name}</strong></> : <>Instead of <strong className="text-fg">{side.name}</strong></>}. Only sides that fit this meal&apos;s time limit and the diet switches are listed.</p>
          <Options key={`${side.slotId}|${side.slug}`} side={side} load={load} onPick={onPick} pending={pending} />
        </div>
      ) : null}
    </Sheet>
  );
}

function Options({ side, load, onPick, pending }: { side: SideRef; load: (side: SideRef) => Promise<SideOption[] | null>; onPick: (side: SideRef, option: SideOption) => void; pending: boolean }) {
  const [state, setState] = useState<SideOption[] | "loading" | "failed">("loading");
  // Fetched once per opening: the parent's functions are new on every render.
  const first = useRef({ side, load });
  const fetchOptions = useCallback(() => {
    const { side: of, load: from } = first.current;
    from(of).then((options) => setState(options ?? "failed"), () => setState("failed"));
  }, []);
  useEffect(fetchOptions, [fetchOptions]);

  if (state === "loading") return <p role="status" className="p-4 text-center text-muted">Finding sides…</p>;
  if (state === "failed") {
    return (
      <div role="alert" className="mt-3 space-y-2">
        <p className="text-sm text-bad">The sides could not be loaded. Check your connection and try again.</p>
        <Button variant="secondary" size="sm" onClick={() => { setState("loading"); fetchOptions(); }}>Try again</Button>
      </div>
    );
  }
  if (state.length === 0) {
    return <p className="mt-3 rounded-card border border-dashed border-line p-4 text-center text-muted">{side.slug === null ? "Nothing fits this meal." : "Nothing else fits this meal. You can remove the side instead."}</p>;
  }
  return (
    <ul className="mt-3 space-y-2">
      {state.map((o) => (
        <li key={o.slug} className="rounded-card border border-strong p-3">
          <p className="text-base font-semibold [overflow-wrap:anywhere]">{o.name}</p>
          <p className="text-sm text-muted tabular-nums">Per serving: {Math.round(o.proteinG)} g protein · {o.kcal} kcal · {o.activeMin} min hands-on</p>
          <Button variant="secondary" className="mt-2 w-full" aria-label={`Pick this: ${o.name}`} disabled={pending} onClick={() => onPick(side, o)}>Pick this</Button>
        </li>
      ))}
    </ul>
  );
}
