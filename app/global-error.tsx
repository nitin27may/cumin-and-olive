"use client";

import "./globals.css";
import { BRAND } from "@/lib/brand";

/** Replaces the whole document when the root layout itself fails, for example when the database is unreachable. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <main role="alert" className="mx-auto max-w-sm p-6 text-center">
          <title>{`Something went wrong · ${BRAND.name}`}</title>
          <h1 className="text-xl font-bold">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted">{BRAND.name} could not be loaded. Try again in a moment.</p>
          <button type="button" onClick={() => retry()} className="mt-4 min-h-11 rounded-control bg-primary px-4 font-semibold text-primaryfg">Try again</button>
          {error.digest ? <p className="mt-3 text-xs text-muted">Reference: {error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
