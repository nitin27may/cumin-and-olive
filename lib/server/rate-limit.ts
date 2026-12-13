import { takeAttempt, type AttemptWindow } from "../auth/attempts";
import type { Db } from "../db/client";

/**
 * Per-account ceilings on the two expensive things a signed-in person can repeat: building a plan and re-encoding a
 * photo. They are far above ordinary use and exist to stop a loop or a script.
 */
export const RATE_LIMITS = {
  "plan-generate": { windows: [{ window: 60, max: 10 }, { window: 3600, max: 60 }], message: "Too many plans in a short time. Wait a few minutes and try again." },
  "photo-upload": { windows: [{ window: 60, max: 20 }, { window: 3600, max: 100 }], message: "Too many photo uploads in a short time. Wait a few minutes and try again." },
} as const satisfies Record<string, { windows: readonly AttemptWindow[]; message: string }>;

export type RateLimitedAction = keyof typeof RATE_LIMITS;

/** Counts one use of `action` by this account. Returns the words to show when it is refused, otherwise null. */
export async function rateLimitMessage(db: Db, action: RateLimitedAction, userId: string, now = Date.now()): Promise<string | null> {
  const { windows, message } = RATE_LIMITS[action];
  for (const limit of windows) {
    if (!await takeAttempt(db, `${action}:${limit.window}:${userId}`, limit, now)) {
      console.warn("Rate limit reached.", { action, windowSeconds: limit.window });
      return message;
    }
  }
  return null;
}
