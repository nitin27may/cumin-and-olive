export { safeAuthReturn } from "../safe-return";

type AuthPath = "/sign-in/email" | "/sign-in/email-otp" | "/sign-in/magic-link" | "/sign-out" | "/delete-household-account" |
  "/email-otp/send-verification-otp" | "/email-otp/verify-email" |
  "/email-otp/request-password-reset" | "/email-otp/reset-password";

/** The provider's own wording for these is for developers ("Invalid OTP"). */
const CODE_MESSAGES: Record<string, string> = {
  INVALID_OTP: "That code is not right. Check the email, or send a new code.",
  OTP_EXPIRED: "That code has expired. Send a new code.",
  TOO_MANY_ATTEMPTS: "Too many wrong codes. Send a new code.",
};

export async function authRequest(path: AuthPath, body: object, headers: Record<string, string> = {}) {
  let response: Response;
  try {
    response = await fetch(`/api/auth${path}`, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const code = data && typeof data === "object" && "code" in data && typeof data.code === "string" ? data.code : "";
    const message = CODE_MESSAGES[code] ?? (data && typeof data === "object" && "message" in data && typeof data.message === "string"
      ? data.message : "Authentication failed. Please try again.");
    throw new Error(response.status === 429 ? "Too many attempts. Wait a minute before trying again." : message);
  }
  if (path === "/delete-household-account") {
    const data: unknown = await response.json().catch(() => null);
    if (!data || typeof data !== "object" || !("success" in data) || data.success !== true) {
      throw new Error("The server did not confirm account deletion. Sign in again to check your account.");
    }
  }
}

/** Legacy invitation tokens are 43 URL-safe characters; anything else is dropped. */
export function legacyInviteToken(value?: string) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}
