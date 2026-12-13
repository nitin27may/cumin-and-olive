"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/**
 * Whether the signed-in person still has to finish their meal profile. The signed-out screens are also what such a
 * person sees, and they must not be offered sign-up again. It lives apart from the signup gate so those screens can read
 * it without importing anything from the auth modules.
 */
const Ctx = createContext(false);

export function SetupPendingProvider({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <Ctx.Provider value={pending}>{children}</Ctx.Provider>;
}

export function useSetupPending() {
  return useContext(Ctx);
}
