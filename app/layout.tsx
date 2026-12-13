import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Bricolage_Grotesque } from "next/font/google";
import { headers } from "next/headers";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { HeaderSettingsLink, Sidebar } from "@/components/Sidebar";
import { RegisterSW } from "@/components/RegisterSW";
import { PrintPreparer } from "@/components/PrintPreparer";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PendingIntentReplay } from "@/components/auth/PendingIntentReplay";
import { RequireAccountProvider } from "@/components/auth/RequireAccount";
import { SetupPendingProvider } from "@/components/AccountKind";
import { isCurator } from "@/lib/auth/curator";
import { photoReviewEnabled } from "@/lib/photos/review-flag";
import { shellAccount } from "@/lib/auth/public-access";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { AdoptHouseholdDefaults } from "@/components/AdoptHouseholdDefaults";
import { HouseholdProvider } from "@/components/household-context";
import { getHouseholdSettings } from "@/lib/server/queries";
import { DEFAULT_LOCALE } from "@/lib/locale";
import "./globals.css";
import "./print.css";

const body = Atkinson_Hyperlegible_Next({ subsets: ["latin"], variable: "--nf-body", display: "swap" });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--nf-display", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Protein Kitchen", template: "%s · Protein Kitchen" },
  description: "Vegetarian meal plans with computed protein, groceries and cook mode.",
  appleWebApp: { capable: true, title: "Kitchen", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0f6b7a" },
    { media: "(prefers-color-scheme: dark)", color: "#0e171c" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // A session cookie without a finished profile (mid-onboarding) is "setup", not a visitor: the shell must not offer signup again.
  const account = await shellAccount();
  const anonymous = account.kind === "visitor";
  const household = account.kind === "member" ? await getHouseholdSettings() : null;
  // Set by proxy.ts for the Content-Security-Policy.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning className={`${body.variable} ${display.variable}`}>
      <head>
        {/* Apply a saved theme before first paint so there is no flash of the wrong colours. */}
        {/* Browsers hide the nonce attribute after parsing, so hydration would otherwise report a mismatch. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("pk-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}` }} />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:p-3">
          Skip to content
        </a>
        <HouseholdProvider locale={household?.locale ?? DEFAULT_LOCALE} paper={household?.paper ?? "a4"}>
        <RequireAccountProvider anonymous={anonymous}>
        <SetupPendingProvider pending={account.kind === "setup"}>
        <div className="lg:flex">
          <Sidebar account={account.kind} photoReview={photoReviewEnabled() && account.kind === "member" && await isCurator(account.member)} />
          <div className="min-w-0 flex-1">
            <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur lg:hidden">
              <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
                <Link href="/" className="inline-flex min-h-11 items-center whitespace-nowrap text-lg font-bold text-primary">
                  Protein Kitchen
                </Link>
                <div className="flex min-w-0 items-center">
                  {account.kind === "visitor" ? (
                    <>
                      <ThemeToggle />
                      <Link href="/sign-in" className="flex min-h-11 items-center whitespace-nowrap rounded-control px-3 text-sm font-semibold text-primary">
                        Sign in
                      </Link>
                    </>
                  ) : account.kind === "setup" ? (
                    <>
                      <Link href="/onboarding" className="flex min-h-11 items-center whitespace-nowrap rounded-control px-2 text-sm font-semibold text-primary">
                        Finish setup
                      </Link>
                      <SignOutButton variant="ghost" className="px-2! text-sm" />
                    </>
                  ) : (
                    <>
                      <Link href="/account" className="flex min-h-11 items-center rounded-control px-2 text-sm font-semibold text-primary">
                        Account
                      </Link>
                      <HeaderSettingsLink />
                    </>
                  )}
                </div>
              </div>
            </header>
            <main id="main" className="mx-auto max-w-2xl lg:max-w-[88rem] lg:px-6">
              {children}
            </main>
          </div>
        </div>
        <BottomNav />
        {account.kind === "member" ? <PendingIntentReplay /> : null}
        </SetupPendingProvider>
        {account.kind === "member" && account.member.role === "owner" && !household?.complete ? <AdoptHouseholdDefaults /> : null}
        </RequireAccountProvider>
        </HouseholdProvider>
        <RegisterSW />
        <PrintPreparer />
      </body>
    </html>
  );
}
