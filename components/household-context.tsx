"use client";

import { createContext, useContext } from "react";
import { DEFAULT_LOCALE, type Locale } from "@/lib/locale";
import type { Paper } from "@/lib/export/schedule-url";

interface HouseholdDisplay {
  locale: Locale;
  paper: Paper;
}

/** A visitor without a household, and anything drawn outside the shell, gets the defaults. */
const Display = createContext<HouseholdDisplay>({ locale: DEFAULT_LOCALE, paper: "a4" });

export function HouseholdProvider({ locale, paper, children }: HouseholdDisplay & { children: React.ReactNode }) {
  return <Display.Provider value={{ locale, paper }}>{children}</Display.Provider>;
}

export const useLocale = () => useContext(Display).locale;
export const useHouseholdPaper = () => useContext(Display).paper;
