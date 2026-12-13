import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Field, Input, Segmented } from "../components/ui";
import { authFieldErrors } from "../lib/auth/form-errors";
import { portionText } from "../lib/nutrition/portion";
import { rovingIndex } from "../lib/ui/roving";

describe("arrow keys in radio groups and tab lists", () => {
  it("moves with wrapping, and jumps to the ends", () => {
    expect(rovingIndex("ArrowRight", 2, 3, "radio")).toBe(0);
    expect(rovingIndex("ArrowLeft", 0, 3, "tab")).toBe(2);
    expect(rovingIndex("Home", 2, 3, "tab")).toBe(0);
    expect(rovingIndex("End", 0, 3, "radio")).toBe(2);
  });

  it("takes up and down for radios only, so a tab list leaves them to scroll the page", () => {
    expect(rovingIndex("ArrowDown", 0, 3, "radio")).toBe(1);
    expect(rovingIndex("ArrowUp", 0, 3, "radio")).toBe(2);
    expect(rovingIndex("ArrowDown", 0, 3, "tab")).toBeNull();
  });

  it("leaves other keys, and keys from outside the group, alone", () => {
    expect(rovingIndex("Enter", 0, 3, "radio")).toBeNull();
    expect(rovingIndex("ArrowRight", -1, 3, "radio")).toBeNull();
    expect(rovingIndex("Home", 0, 0, "radio")).toBeNull();
  });

  it("gives a group one tab stop: the chosen option, or the first when none is chosen", () => {
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
    const stops = (value: string) => [...renderToStaticMarkup(createElement(Segmented<string>, { value, options, label: "Pick", onChange: () => undefined }))
      .matchAll(/tabindex="(-?\d)"/g)].map((m) => m[1]);
    expect(stops("b")).toEqual(["-1", "0"]);
    expect(stops("")).toEqual(["0", "-1"]);
  });
});

describe("a field and its messages", () => {
  const field = (props: { hint?: string; error?: string }) =>
    renderToStaticMarkup(createElement(Field, { label: "Weight", htmlFor: "weight", ...props } as Parameters<typeof Field>[0], createElement(Input, { id: "weight" })));

  it("describes the input with its hint", () => {
    const html = field({ hint: "In kilograms." });
    expect(html).toContain('aria-describedby="weight-hint"');
    expect(html).toContain('<p id="weight-hint"');
    expect(html).not.toContain("aria-invalid");
  });

  it("describes the input with its error and marks it invalid", () => {
    const html = field({ hint: "In kilograms.", error: "Enter your weight." });
    expect(html).toContain('aria-describedby="weight-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('<p id="weight-error"');
  });

  it("adds nothing when there is nothing to say", () => {
    expect(field({})).not.toMatch(/aria-describedby|aria-invalid/);
  });
});

describe("sign-in form checks", () => {
  it("says what to type, under the field concerned", () => {
    expect(authFieldErrors({ email: "" }).email).toBe("Enter your email address.");
    expect(authFieldErrors({ email: "cook@" }).email).toMatch(/name@example\.com/);
    expect(authFieldErrors({ email: " cook@example.test " })).toEqual({});
    expect(authFieldErrors({ email: "a@b.test", otp: "12" }).otp).toBeDefined();
  });

  it("applies the length rule to a new password only", () => {
    expect(authFieldErrors({ email: "a@b.test", password: "short" })).toEqual({});
    expect(authFieldErrors({ email: "a@b.test", password: "" }).password).toBe("Enter your password.");
    expect(authFieldErrors({ email: "a@b.test", password: "short", newPassword: true }).password).toBe("Use 12 to 128 characters.");
  });
});

describe("portion wording", () => {
  it("is singular up to one serving", () => {
    expect(portionText(0.75, 200).detail).toBe("¾ serving");
    expect(portionText(1, 200).detail).toBe("1 serving");
    expect(portionText(1.5, 200).detail).toBe("1½ servings");
  });
});
