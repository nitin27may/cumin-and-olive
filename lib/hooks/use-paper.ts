"use client";

import { useState, useSyncExternalStore } from "react";
import { readPaper, savePaper, subscribePaper } from "@/lib/export/paper-choice";
import type { Paper } from "@/lib/export/schedule-url";
import { useHouseholdPaper } from "@/components/household-context";

/** The saved paper size and how to change it. A change also holds for this screen when the browser refuses to store it. */
export function usePaper(): [Paper, (paper: Paper) => void] {
  const household = useHouseholdPaper();
  const saved = useSyncExternalStore(subscribePaper, readPaper, () => null);
  const [chosen, setChosen] = useState<Paper | null>(null);
  return [chosen ?? saved ?? household, (paper) => { setChosen(paper); savePaper(paper); }];
}
