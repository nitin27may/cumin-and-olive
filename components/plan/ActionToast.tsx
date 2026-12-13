"use client";

import { useEffect } from "react";
import { XIcon } from "@/components/icons";

export type ActionMessage = { tone: "ok" | "bad"; text: string };

/** How long a success stays up. An error stays until it is dismissed or the next action starts. */
const OK_MS = 8000;

const box = "pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-card border py-1 pl-3 pr-1 text-sm font-semibold shadow-lg";

/**
 * The answer to an action, fixed above the phone's bottom bar (bottom right on wide screens) so it is seen wherever the
 * page is scrolled to. Both live regions are always in the page, so a new message is announced.
 */
export function ActionToast({ message, onDismiss }: { message: ActionMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (message?.tone !== "ok") return;
    const timer = setTimeout(onDismiss, OK_MS);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  const body = message ? (
    <div className={`${box} ${message.tone === "ok" ? "border-ok/30 bg-oksoft text-ok" : "border-bad/30 bg-badsoft text-bad"}`}>
      <p className="min-w-0 flex-1 py-2.5 [overflow-wrap:anywhere]">{message.text}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message" className="flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-surface2">
        <XIcon className="size-4" />
      </button>
    </div>
  ) : null;

  return (
    <div data-print="hide" data-testid="action-toast" className="pointer-events-none fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center lg:bottom-4 lg:left-auto lg:right-4 lg:w-96">
      <div role="status" className="contents">{message?.tone === "ok" ? body : null}</div>
      <div role="alert" className="contents">{message?.tone === "bad" ? body : null}</div>
    </div>
  );
}
