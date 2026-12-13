/**
 * Where to go after signing in: a path on this site, or "/". Kept apart from the auth transport so that device storage,
 * which the signed-out screens read, does not depend on the auth modules.
 */
export function safeAuthReturn(value?: string) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x20]/.test(value)) return "/";
  const url = new URL(value, "https://return.invalid");
  if (["/sign-in", "/sign-up", "/verify-email", "/reset-password", "/onboarding"].includes(url.pathname)) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
