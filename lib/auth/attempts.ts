import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { authRateLimits } from "../db/schema";

export interface AttemptWindow {
  /** Seconds the window lasts from its first attempt. */
  window: number;
  /** Attempts allowed inside one window. */
  max: number;
}

/**
 * Atomically counts one attempt against a key; false once the window's allowance is spent. The count lives in the shared
 * limiter table, so it holds across server instances.
 */
export async function takeAttempt(db: Db, key: string, { window, max }: AttemptWindow, now = Date.now()): Promise<boolean> {
  const windowMs = window * 1000;
  const [row] = await db.insert(authRateLimits).values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: authRateLimits.key,
      set: {
        count: sql`case when ${authRateLimits.lastRequest} < ${now - windowMs} then 1 else ${authRateLimits.count} + 1 end`,
        lastRequest: sql`case when ${authRateLimits.lastRequest} < ${now - windowMs} then ${now} else ${authRateLimits.lastRequest} end`,
      },
    }).returning({ count: authRateLimits.count });
  return (row?.count ?? 1) <= max;
}
