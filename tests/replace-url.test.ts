import { afterEach, describe, expect, it, vi } from "vitest";
import { addressQuery, replaceUrl } from "../lib/filters/replace-url";

afterEach(() => vi.unstubAllGlobals());

describe("replaceUrl", () => {
  it("writes a plain state, so Next does not mistake it for one of its own writes", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", { history: { state: { __NA: true }, replaceState } });
    replaceUrl("/recipes?course=bread");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/recipes?course=bread");
  });

  it("reads the address query in the spelling useSearchParams uses", () => {
    vi.stubGlobal("window", { location: { search: "?q=dal%20tadka&course=main,side" } });
    expect(addressQuery()).toBe("q=dal+tadka&course=main%2Cside");
  });
});
