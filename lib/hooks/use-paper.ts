"use client";

import { useState, useSyncExternalStore } from "react";
import { readPaper, savePaper, subscribePaper } from "@/lib/export/paper-choice";
import type { Paper } from "@/lib/export/schedule-url";

/** The saved paper size and how to change it. A change also holds for this screen when the browser refuses to store it. */
export function usePaper(): [Paper, (paper: Paper) => void] {
  const saved = useSyncExternalStore(subscribePaper, readPaper, () => "a4" as const);
  const [chosen, setChosen] = useState<Paper | null>(null);
  return [chosen ?? saved, (paper) => { setChosen(paper); savePaper(paper); }];
}
