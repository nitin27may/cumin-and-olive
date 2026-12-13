import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "../lib/push/endpoint";
import { acceptsPushEndpoint } from "../lib/reminders/transport";

describe("push endpoint allow-list", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91",
    "https://fcm.googleapis.com/wp/abc",
    "https://android.googleapis.com/gcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGZ-abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://FCM.googleapis.com:443/fcm/send/abc",
  ])("accepts %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user@fcm.googleapis.com/fcm/send/abc",
    "https://user:secret@web.push.apple.com/abc",
    "https://fcm.googleapis.com.attacker.example/abc",
    "https://attacker.example/fcm.googleapis.com",
    "https://evilpush.apple.com/abc",
    "https://push.apple.com.attacker.example/abc",
    "https://storage.googleapis.com/bucket/object",
    "https://127.0.0.1/abc",
    "https://[::1]/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/abc",
    "https://push.example.test/device",
    "not a url",
    "",
  ])("refuses %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
  });

  it("accepts only synthetic devices while the loopback browser fixture is configured", () => {
    const env = {
      NODE_ENV: "development", DATABASE_ENV: "development", AUTH_TEST_MAILBOX: "1",
      DATABASE_URL: "postgres://fixture@127.0.0.1:5432/protein_kitchen_e2e",
      REMINDER_TEST_PUSH_URL: "http://127.0.0.1:32111", REMINDER_TEST_PUSH_SECRET: "synthetic-push-fixture-secret-for-tests",
    };
    expect(acceptsPushEndpoint("https://push.example.test/device", env)).toBe(true);
    expect(acceptsPushEndpoint("https://fcm.googleapis.com/fcm/send/abc", env)).toBe(false);
    expect(() => acceptsPushEndpoint("https://push.example.test/device", { ...env, VERCEL: "1" })).toThrow();
    expect(acceptsPushEndpoint("https://push.example.test/device", {})).toBe(false);
  });
});
