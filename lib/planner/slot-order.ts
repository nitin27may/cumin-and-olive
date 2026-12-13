import type { Slot } from "./types";

/** The order meals happen in a day. Every screen and export lists them this way. */
export const SLOT_ORDER: readonly Slot[] = ["breakfast", "lunch", "dinner", "snack", "shake"];

const rank = (slot: string): number => (SLOT_ORDER as readonly string[]).indexOf(slot);

/** Sorts meal names by when they are eaten, not by the order they were ticked in. */
export function inSlotOrder<T extends string>(slots: readonly T[]): T[] {
  return [...slots].sort((a, b) => rank(a) - rank(b));
}
