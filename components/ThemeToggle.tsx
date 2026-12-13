"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { onRovingKeyDown } from "@/lib/ui/roving";

type Mode = "system" | "light" | "dark";
const ORDER: Mode[] = ["system", "light", "dark"];
const LABEL: Record<Mode, string> = { system: "Auto", light: "Light", dark: "Dark" };

/** Half-filled circle for "follow the device", sun for light, moon for dark. */
const ICON: Record<Mode, ReactNode> = {
  system: <><circle cx="10" cy="10" r="6.5" /><path d="M10 3.5a6.5 6.5 0 010 13z" fill="currentColor" /></>,
  light: <><circle cx="10" cy="10" r="3.5" /><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.5 1.5M14.2 14.2l1.5 1.5M4.3 15.7l1.5-1.5M14.2 5.8l1.5-1.5" /></>,
  dark: <path d="M16 12.2A6.5 6.5 0 017.8 4a6.5 6.5 0 108.2 8.2z" />,
};

function apply(mode: Mode) {
  const root = document.documentElement;
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
}

export function ThemeToggle({ variant = "button" }: { variant?: "button" | "segmented" }) {
  const [mode, setMode] = useState<Mode>("system");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pk-theme");
      if (saved === "light" || saved === "dark") setMode(saved);
    } catch {
      /* storage can be blocked; the system theme is a fine default */
    }
  }, []);

  function next() {
    choose(ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]!);
  }

  function choose(m: Mode) {
    setMode(m);
    apply(m);
    try {
      if (m === "system") localStorage.removeItem("pk-theme");
      else localStorage.setItem("pk-theme", m);
    } catch {
      /* ignore */
    }
  }

  if (variant === "segmented") {
    return (
      <div role="radiogroup" aria-label="Colour theme" onKeyDown={(e) => onRovingKeyDown(e, "radio")} className="grid grid-cols-3 gap-1 rounded-control border border-line bg-surface2 p-1">
        {ORDER.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1} onClick={() => choose(m)}
            className={`min-h-11 rounded-[0.5rem] lg:pointer-fine:min-h-9 text-sm font-semibold ${mode === m ? "bg-surface text-primary shadow-sm" : "text-muted hover:text-fg"}`}>
            {LABEL[m]}
          </button>
        ))}
      </div>
    );
  }

  return (
    <button type="button" onClick={next} aria-label={`Colour theme: ${LABEL[mode]}. Tap to change.`} title={`Colour theme: ${LABEL[mode]}`} className="flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface2">
      <svg viewBox="0 0 20 20" width="1.25rem" height="1.25rem" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false">
        {ICON[mode]}
      </svg>
    </button>
  );
}
