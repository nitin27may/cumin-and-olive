import { defineConfig, devices } from "@playwright/test";
import { e2eTarget } from "./tests/e2e/target";

e2eTarget(process.env.POSTGRES_E2E_URL);
const port = process.env.E2E_PORT ?? "3112";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./tests/e2e/setup.ts",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`, locale: "en-CA", timezoneId: "UTC", trace: "retain-on-failure", screenshot: "only-on-failure",
  },
  // The phone is the primary target and runs every spec. The accessibility and desktop specs run afterwards, in
  // projects of their own: they sign in the shared member, and auth specs expect the household without it.
  projects: [
    { name: "phone-chromium", testIgnore: ["**/a11y.spec.ts", "**/desktop*.spec.ts"], use: { ...devices["Pixel 7"] } },
    { name: "phone-a11y", testMatch: "**/a11y.spec.ts", use: { ...devices["Pixel 7"] } },
    { name: "desktop-chromium", testMatch: ["**/a11y.spec.ts", "**/desktop*.spec.ts"], use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "pnpm exec tsx scripts/e2e-server.ts",
    url: `http://127.0.0.1:${port}/recipes`, timeout: 120_000, reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
