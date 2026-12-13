"use client";

import { useSetupPending } from "@/components/AccountKind";
import { Card, LinkButton } from "@/components/ui";

/** Why to make an account. On wide screens the side rail already carries both buttons, so they are not repeated here. */
export function KeepPlansCard() {
  if (useSetupPending()) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold">Keep your plans</h2>
      <p className="mt-1 text-sm text-muted">An account saves plans, ticks groceries and remembers favourites and ratings.</p>
      <div className="mt-3 flex flex-wrap gap-2 lg:hidden">
        <LinkButton href="/sign-up" variant="secondary" size="sm">Create account</LinkButton>
        <LinkButton href="/sign-in" variant="ghost" size="sm">Sign in</LinkButton>
      </div>
    </Card>
  );
}
