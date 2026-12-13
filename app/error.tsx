"use client";

import { Button, LinkButton } from "@/components/ui";

/** Shown when a page fails to render. Server error details stay on the server; the digest matches them to the logs. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert" className="mx-4 mt-6 rounded-card border border-line bg-surface p-6 text-center">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted">This page could not be loaded. Nothing you saved earlier is lost.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <LinkButton href="/" variant="secondary">Go to the home page</LinkButton>
      </div>
      {error.digest ? <p className="mt-3 text-xs text-muted">Reference: {error.digest}</p> : null}
    </div>
  );
}
