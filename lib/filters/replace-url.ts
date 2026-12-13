/**
 * Rewrites the address of the current history entry without a server round trip.
 *
 * The state must be `null`. Next patches history.replaceState and treats a state carrying its own marker, which
 * `window.history.state` does, as its own write: useSearchParams would keep the old query and the next refresh would
 * put the old address back. Given a plain state, Next copies its entry data across and takes in the new URL.
 */
export function replaceUrl(url: string): void {
  window.history.replaceState(null, "", url);
}

/** The query of the address bar, spelled as useSearchParams spells it. */
export function addressQuery(): string {
  return new URLSearchParams(window.location.search).toString();
}
