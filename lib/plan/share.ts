/**
 * The device share sheet and the clipboard. `navigator.share` only works straight from a tap, so these call it before
 * any await and report how it ended.
 */

export type ShareOutcome = "shared" | "cancelled" | "failed" | "unsupported";

export function share(data: ShareData): Promise<ShareOutcome> {
  if (typeof navigator.share !== "function") return Promise.resolve("unsupported");
  // Closing the sheet rejects with AbortError. That is a choice, not a fault.
  return navigator.share(data).then(
    () => "shared" as const,
    (error: unknown) => ((error as { name?: string } | null)?.name === "AbortError" ? "cancelled" : "failed"),
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** True where the share sheet takes a PDF file. Asked with an empty stand-in, before anything is downloaded. */
export function canSharePdf(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({ files: [new File([], "plan.pdf", { type: "application/pdf" })] });
}

export async function fetchPdf(url: string): Promise<File> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("application/pdf")) throw new Error(`PDF request failed with ${res.status}`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "meal-plan.pdf";
  return new File([await res.blob()], name, { type: "application/pdf" });
}
