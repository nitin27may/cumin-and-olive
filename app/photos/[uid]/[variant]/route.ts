import { and, eq } from "drizzle-orm";
import { memberHouseholdAccess } from "@/lib/auth/household-access";
import { HouseholdAccessError } from "@/lib/auth/household";
import { getBlobStore } from "@/lib/blob";
import * as s from "@/lib/db/schema";
import { isPhotoUid, photoKeys } from "@/lib/photos/keys";
import { getDb } from "@/lib/server/context";
import { routeAccess } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/**
 * Serves a photo by uid. The URL is the contract pages use; the bytes come from the BlobStore. A photo whose row is gone
 * is a 404 even if a stray file is left. Authorization is checked on every fetch, including after account changes:
 * `no-cache` lets the browser keep a private copy but not show it without asking again. The bytes behind a uid never
 * change, so an allowed request that already has them gets an empty 304.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ uid: string; variant: string }> }): Promise<Response> {
  const access = await routeAccess(_req);
  if (access.response) return access.response;
  const { uid, variant } = await params;
  const missing = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!isPhotoUid(uid) || (variant !== "master" && variant !== "thumb")) return missing();
  const db = await getDb();
  let householdId: string;
  try {
    householdId = (await memberHouseholdAccess(db, access.member)).householdId;
  } catch (error) {
    if (!(error instanceof HouseholdAccessError)) throw error;
    return new Response("Household not available", { status: 403, headers: { "Cache-Control": "private, no-store" } });
  }
  const [row] = await db.select({ id: s.photos.id }).from(s.photos).where(and(eq(s.photos.uid, uid), eq(s.photos.householdId, householdId))).limit(1);
  if (!row) return missing();
  const caching = { "Cache-Control": "private, no-cache", ETag: `"${uid}-${variant}"`, Vary: "Cookie" };
  if (_req.headers.get("if-none-match") === caching.ETag) return new Response(null, { status: 304, headers: caching });
  const blob = await getBlobStore().get(photoKeys(uid)[variant]);
  if (!blob) return missing();
  return new Response(Buffer.from(blob.bytes), {
    headers: {
      "Content-Type": "image/webp",
      ...caching,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
