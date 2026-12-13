/**
 * One Content-Security-Policy for every page. A client-side navigation keeps the policy of the document that was first
 * loaded, so a source needed by any page has to be listed here rather than on that page's route.
 */

/** Candidate thumbnails on /photos/review, as listed in data/photo-candidates.json. */
export const PHOTO_CANDIDATE_HOSTS = ["https://upload.wikimedia.org", "https://thumb.wikimedia.org", "https://api.openverse.org"];
/** The only players lib/links/url.ts builds an embed for. */
export const VIDEO_EMBED_HOSTS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"];

export function contentSecurityPolicy(nonce: string, { development }: { development: boolean }): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // Next puts the nonce on its own scripts; 'strict-dynamic' lets those load their chunks. React needs eval in development only.
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(development ? ["'unsafe-eval'"] : [])],
    // Style attributes rendered by React and the stylesheets the spreadsheet injects cannot carry a nonce.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...PHOTO_CANDIDATE_HOSTS],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'"],
    "frame-src": VIDEO_EMBED_HOSTS,
    "worker-src": ["'self'"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives).map(([name, sources]) => `${name} ${sources.join(" ")}`).join("; ");
}
