import type { Metadata } from "next";
import { LinkButton } from "@/components/ui";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <div className="mx-4 mt-6 rounded-card border border-line bg-surface p-6 text-center">
      <h1 className="text-xl font-bold">Page not found</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted">The link may be old, or the item is not available in your household.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <LinkButton href="/">Go to the home page</LinkButton>
        <LinkButton href="/recipes" variant="secondary">Browse recipes</LinkButton>
      </div>
    </div>
  );
}
