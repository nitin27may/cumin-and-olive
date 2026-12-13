import { eq, sql } from "drizzle-orm";
import { HouseholdAccessError } from "../auth/household";
import { refreshHouseholdAccess, type HouseholdAccess } from "../auth/household-access";
import { withTx } from "../db/tx";
import type { Db } from "../db/client";
import { households } from "../db/schema";
import { browserDefaults, HouseholdSettingsInput, type StoredHouseholdSettings } from "../household/settings";

export async function readHouseholdSettings(db: Db, householdId: string): Promise<StoredHouseholdSettings | undefined> {
  const [row] = await db.select({ timeZone: households.timeZone, locale: households.locale, paperSize: households.paperSize })
    .from(households).where(eq(households.id, householdId)).limit(1);
  return row;
}

async function asOwner<T>(db: Db, access: HouseholdAccess, write: (tx: Db, householdId: string) => Promise<T>): Promise<T> {
  return withTx(db, async (tx) => {
    const current = await refreshHouseholdAccess(tx, access);
    if (current.role !== "owner") throw new HouseholdAccessError("Only a household owner can change household settings.");
    return write(tx, current.householdId);
  });
}

export async function saveHouseholdSettings(db: Db, access: HouseholdAccess, input: unknown): Promise<void> {
  const v = HouseholdSettingsInput.parse(input);
  await asOwner(db, access, async (tx, householdId) => {
    await tx.update(households).set({ timeZone: v.timeZone, locale: v.locale, paperSize: v.paper, updatedAt: new Date() })
      .where(eq(households.id, householdId));
  });
}

/** Fills only what nobody has set, so a browser can never overwrite a choice. */
export async function adoptBrowserDefaults(db: Db, access: HouseholdAccess, language: string, timeZone: string): Promise<void> {
  const found = browserDefaults(language, timeZone);
  await asOwner(db, access, async (tx, householdId) => {
    await tx.update(households).set({
      timeZone: sql`coalesce(${households.timeZone}, ${found.timeZone})`,
      locale: sql`coalesce(${households.locale}, ${found.locale})`,
      paperSize: sql`coalesce(${households.paperSize}, ${found.paper})`,
      updatedAt: new Date(),
    }).where(eq(households.id, householdId));
  });
}
