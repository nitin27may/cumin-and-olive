import { NextRequest } from "next/server";
// @ts-expect-error Next ships its compiled path-to-regexp without types; this is the matcher next.config sources use.
import { pathToRegexp } from "next/dist/compiled/path-to-regexp";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../next.config";
import { contentSecurityPolicy } from "../lib/security/csp";
import { config as proxyConfig, proxy } from "../proxy";

const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1);
afterEach(() => { vi.unstubAllEnvs(); });

describe("content security policy", () => {
  it("allows only nonced scripts, and eval in development alone", () => {
    const production = contentSecurityPolicy("abc", { development: false });
    expect(directive(production, "script-src")).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
    expect(directive(contentSecurityPolicy("abc", { development: true }), "script-src")).toContain("'unsafe-eval'");
    expect(directive(production, "object-src")).toEqual(["'none'"]);
    expect(directive(production, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(production, "base-uri")).toEqual(["'self'"]);
    expect(directive(production, "connect-src")).toEqual(["'self'"]);
  });

  it("lists every host a recipe photo candidate is loaded from", () => {
    const data = JSON.parse(readFileSync("data/photo-candidates.json", "utf8")) as Record<string, Record<string, { image_url: string }[]>>;
    const hosts = new Set([...Object.values(data.recipes!), ...Object.values(data.ingredients!)].flat().map((c) => new URL(c.image_url).origin));
    const allowed = directive(contentSecurityPolicy("abc", { development: false }), "img-src")!;
    for (const host of hosts) expect(allowed).toContain(host);
  });

  it("sends a fresh nonce on the response and forwards it to rendering", () => {
    vi.stubEnv("NODE_ENV", "production");
    const run = () => proxy(new NextRequest("https://kitchen.example.test/recipes"));
    const [first, second] = [run(), run()];
    const policy = first.headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(policy)![1]!;
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(policy).not.toContain("'unsafe-eval'");
    expect(second.headers.get("content-security-policy")).not.toBe(policy);
  });

  it("runs on pages and not on static files or API routes", () => {
    const matcher = pathToRegexp(proxyConfig.matcher[0]!);
    for (const path of ["/", "/recipes", "/plan/1", "/photos/review", "/sign-in"]) expect(matcher.test(path), path).toBe(true);
    for (const path of ["/api/health", "/_next/static/chunk.js", "/library-photos/a/thumb", "/sw.js", "/icon.svg", "/manifest.webmanifest"]) expect(matcher.test(path), path).toBe(false);
  });

  it("denies unused browser features on every response", async () => {
    for (const entry of await config.headers!()) {
      const headers = Object.fromEntries(entry.headers.map((h) => [h.key, h.value]));
      expect(headers["Permissions-Policy"]).toContain("geolocation=()");
      expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    }
  });
});
