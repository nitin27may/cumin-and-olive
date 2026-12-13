"use client";

import { useEffect, useState } from "react";
import { getPlanSheet } from "@/app/actions";
import type { PlanExport } from "@/lib/export/model";

/**
 * The export model behind the spreadsheet and the share sheet. It repeats every meal, total and grocery line of the plan,
 * so it is fetched when one of those is opened rather than sent with every plan page. `version` is anything that changes
 * when the plan does; a new one fetches again.
 */
export function usePlanSheet(planId: number, wanted: boolean, version: unknown): { sheet: PlanExport | null; failed: boolean; retry: () => void } {
  const [loaded, setLoaded] = useState<{ version: unknown; sheet: PlanExport | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    getPlanSheet(planId).then(
      (result) => { if (current) setLoaded({ version, sheet: result.ok ? result.sheet : null }); },
      () => { if (current) setLoaded({ version, sheet: null }); },
    );
    return () => { current = false; };
  }, [planId, wanted, version, attempt]);

  const fresh = loaded && loaded.version === version ? loaded : null;
  return {
    sheet: fresh?.sheet ?? null,
    failed: !!fresh && !fresh.sheet,
    retry: () => { setLoaded(null); setAttempt((n) => n + 1); },
  };
}
