"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";
import { SignOutButton } from "./auth/SignOutButton";
import { BRAND } from "@/lib/brand";

function icon(d: string): ReactNode {
  return (
    <svg viewBox="0 0 20 20" width="1.25rem" height="1.25rem" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/** Shared by the desktop rail and the phone bottom bar so both show the same destinations. */
export const NAV_ICONS = {
  plan: icon("M3 6.5A1.5 1.5 0 014.5 5h11A1.5 1.5 0 0117 6.5v9a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 013 15.5v-9zM3 9h14M7 3v3M13 3v3"),
  plans: icon("M7 5h10M7 10h10M7 15h10M3 5h.5M3 10h.5M3 15h.5"),
  recipes: icon("M4 5.5C4 4.7 4.7 4 5.5 4H16v11H5.5A1.5 1.5 0 004 16.5v-11zM4 16.5A1.5 1.5 0 005.5 18H16v-3"),
  ingredients: icon("M16 4C8 4 4 8 4 13c0 1 .3 2 .8 3 1 .5 2 .8 3 .8 5 0 8.200-4 8.200-12.800zM4.800 16C7 12 10 9.500 13 8"),
  foods: icon("M6 7h8l1 2.500V16a1 1 0 01-1 1H6a1 1 0 01-1-1V9.500L6 7zM5 9.500h10M7.500 7V4.500h5V7"),
  groceries: icon("M3 7h14l-1.300 8.200a1.500 1.500 0 01-1.500 1.300H5.800a1.500 1.500 0 01-1.500-1.300L3 7zM7 7l2-3.500M13 7l-2-3.500"),
  profiles: icon("M10 10a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM3.500 17c.5-3 3.200-5 6.500-5s6 2 6.500 5"),
  settings: icon("M10 12.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM16 10l1.500-1-1-2-1.800.3-1.200-1.200.3-1.800-2-1-1 1.500h-1.600l-1-1.500-2 1 .3 1.800L5.300 6.300 3.500 6l-1 2 1.500 1v1.600l-1.500 1 1 2 1.800-.3 1.200 1.200-.3 1.800 2 1 1-1.500h1.600l1 1.500 2-1-.3-1.800 1.200-1.200 1.800.3 1-2-1.500-1V10z"),
};

const links = [
  { href: "/", label: "Today", hint: "Today and your meal plans", icon: NAV_ICONS.plan, match: (p: string) => p === "/" },
  { href: "/plans", label: "Plans", hint: "Current, upcoming and past", icon: NAV_ICONS.plans, match: (p: string) => p.startsWith("/plan") },
  { href: "/recipes", label: "Recipes", hint: "Browse and cook", icon: NAV_ICONS.recipes, match: (p: string) => p.startsWith("/recipes") },
  { href: "/ingredients", label: "Ingredients", hint: "Nutrition and how to eat", icon: NAV_ICONS.ingredients, match: (p: string) => p.startsWith("/ingredients") },
  { href: "/foods", label: "Your foods", hint: "Packaged foods from their labels", icon: NAV_ICONS.foods, match: (p: string) => p.startsWith("/foods"), signedIn: true },
  { href: "/groceries", label: "Groceries", hint: "The grocery list", icon: NAV_ICONS.groceries, match: (p: string) => p.startsWith("/groceries") },
  { href: "/profiles", label: "Profiles", hint: "People and targets", icon: NAV_ICONS.profiles, match: (p: string) => p.startsWith("/profiles") },
];

const settings = { href: "/settings", label: "Settings", icon: NAV_ICONS.settings, match: (p: string) => p.startsWith("/settings") };

function NavLink({ l, active }: { l: { href: string; label: string; icon: ReactNode; hint?: string }; active: boolean }) {
  return (
    <Link href={l.href} aria-current={active ? "page" : undefined} title={l.hint}
      className={`flex min-h-11 items-center gap-3 rounded-control px-3 text-[0.95rem] font-semibold transition-colors ${active ? "bg-primarysoft text-primary" : "text-fg hover:bg-surface2"}`}>
      <span className={active ? "text-primary" : "text-muted"}>{l.icon}</span>
      {l.label}
    </Link>
  );
}

const footerLink = "flex min-h-11 items-center underline-offset-2 hover:underline lg:pointer-fine:min-h-8";

/** Phone header shortcut; the label lives in aria-label so the icon button stays 44 px wide. */
export function HeaderSettingsLink() {
  return (
    <Link href="/settings" aria-label="Settings" className="flex size-11 items-center justify-center rounded-control text-muted hover:bg-surface2">
      {NAV_ICONS.settings}
    </Link>
  );
}

const AUTH_ROUTES = ["/sign-in", "/sign-up", "/verify-email", "/reset-password"];

/** The visitor's way in from the phone header. The sign-in pages carry their own, so it is left out there. */
export function HeaderSignInLink() {
  if (AUTH_ROUTES.includes(usePathname())) return null;
  return (
    <Link href="/sign-in" className="flex min-h-11 items-center whitespace-nowrap rounded-control px-3 text-sm font-semibold text-primary">
      Sign in
    </Link>
  );
}

/** Desktop navigation rail. Phones use the header and bottom bar instead. */
export function Sidebar({ account, photoReview }: { account: "visitor" | "setup" | "member"; photoReview: boolean }) {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface lg:flex">
      <div className="px-5 pb-5 pt-6">
        <Link href="/" className="font-display text-xl font-bold leading-none text-primary">{BRAND.name}</Link>
        <p className="mt-1 text-xs text-muted">{BRAND.tagline}</p>
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
        {links.filter((l) => account !== "visitor" || !l.signedIn).map((l) => <NavLink key={l.href} l={l} active={l.match(path)} />)}
      </nav>
      <div className="space-y-2 border-t border-line p-3">
        {account === "member" ? (
          <>
            <Link href="/account" className="flex min-h-11 items-center rounded-control px-3 font-semibold text-primary">Your account</Link>
            <NavLink l={settings} active={settings.match(path)} />
          </>
        ) : account === "setup" ? (
          <div aria-label="Account" role="group" className="space-y-2">
            <Link href="/onboarding" className="flex min-h-11 items-center justify-center rounded-control bg-primary px-3 font-semibold text-primaryfg hover:opacity-90">Finish setting up</Link>
            <SignOutButton className="w-full" />
          </div>
        ) : (
          <div aria-label="Account" role="group" className="space-y-2">
            <Link href="/sign-up" className="flex min-h-11 items-center justify-center rounded-control border border-line px-3 font-semibold text-primary hover:bg-surface2">Create account</Link>
            <Link href="/sign-in" className="flex min-h-11 items-center justify-center rounded-control border border-line px-3 font-semibold text-primary hover:bg-surface2">Sign in</Link>
          </div>
        )}
        <ThemeToggle variant="segmented" />
        <div className="flex flex-col px-3 text-xs text-muted">
          {account === "member" && photoReview ? <Link href="/photos/review" className={footerLink}>Review photos</Link> : null}
          {account === "member" ? <Link href="/credits" className={footerLink}>Photo credits</Link> : null}
          <Link href="/privacy" className={footerLink}>Privacy</Link>
        </div>
      </div>
    </aside>
  );
}
