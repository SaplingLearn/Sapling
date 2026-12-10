import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("keeps a font size and a text colour together", () => {
    expect(cn("text-md text-text-dim")).toBe("text-md text-text-dim");
    expect(cn("text-2xs", "text-err")).toBe("text-2xs text-err");
  });

  it("lets a later font size win", () => {
    expect(cn("text-md", "text-lg")).toBe("text-lg");
  });

  it("lets a later colour win", () => {
    expect(cn("text-text", "text-text-muted")).toBe("text-text-muted");
    expect(cn("bg-bg-panel", "bg-sap-50")).toBe("bg-sap-50");
  });

  it("keeps border width and border colour", () => {
    expect(cn("border border-border")).toBe("border border-border");
  });

  it("merges theme radii and shadows", () => {
    expect(cn("rounded-sm", "rounded-lg")).toBe("rounded-lg");
    expect(cn("shadow-sm", "shadow-md")).toBe("shadow-md");
  });

  it("keeps font family and weight", () => {
    expect(cn("font-display font-medium")).toBe("font-display font-medium");
  });

  it("treats the band-scaled layout space as spacing", () => {
    // tokens.css "Screen-size bands": px-page-x and friends are paddings and
    // gaps like any other, so a later one replaces an earlier one.
    expect(cn("px-8", "px-page-x")).toBe("px-page-x");
    expect(cn("px-page-x", "px-4")).toBe("px-4");
    expect(cn("gap-6", "gap-x-column")).toBe("gap-6 gap-x-column");
    expect(cn("gap-stack", "gap-5")).toBe("gap-5");
    expect(cn("px-page-x py-page-y")).toBe("px-page-x py-page-y");
  });

  it("drops falsy values", () => {
    expect(cn("p-2", false, null, undefined, 0 && "x", "m-1")).toBe("p-2 m-1");
  });
});

describe("cn and line height", () => {
  it("keeps a leading class before a font size", () => {
    expect(cn("leading-[1.6]", "text-md")).toBe("leading-[1.6] text-md");
  });
});
