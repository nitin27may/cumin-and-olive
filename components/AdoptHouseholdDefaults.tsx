"use client";

import { useEffect, useRef } from "react";
import { adoptBrowserHouseholdDefaults } from "@/app/actions";

/** For an owner whose household has not chosen yet: starts it off with what their browser says. Shows nothing. */
export function AdoptHouseholdDefaults() {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // A failure costs nothing: the fallbacks stay, and the next page load asks again.
    adoptBrowserHouseholdDefaults(navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone)
      .catch((error: unknown) => console.warn("Household defaults were not saved.", error));
  }, []);
  return null;
}
