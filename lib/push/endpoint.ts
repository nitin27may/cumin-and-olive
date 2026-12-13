/**
 * The server posts to whatever endpoint a browser registered, so only the push services that browsers actually use
 * are accepted. Without this a signed-in member could point the reminder sender at any HTTPS host.
 */
const EXACT_HOSTS = new Set([
  "fcm.googleapis.com", // Chrome, Edge on Android, Samsung Internet, Brave, Opera
  "android.googleapis.com", // older Chrome registrations
  "updates.push.services.mozilla.com", // Firefox
]);

/** Services that hand out per-region or per-shard subdomains. */
const HOST_SUFFIXES = [
  ".push.apple.com", // Safari and installed web apps on iOS
  ".notify.windows.com", // Edge on Windows
  ".push.services.mozilla.com",
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return EXACT_HOSTS.has(url.hostname) || HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
}
