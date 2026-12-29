import { describe, expect, it } from "vitest";

import { notesAction } from "./notesAction";
import { pdfAssetUrls } from "./pdfjs";
import { imagePercent, nextZoomStep, parsePageInput } from "./zoom";

describe("nextZoomStep", () => {
  it("moves to the neighbouring step, from a fit too", () => {
    expect(nextZoomStep(100, 1)).toBe(125);
    expect(nextZoomStep(100, -1)).toBe(75);
    expect(nextZoomStep(113.4, 1)).toBe(125);
    expect(nextZoomStep(113.4, -1)).toBe(100);
    expect(nextZoomStep(99.8, 1)).toBe(125);
  });

  it("stops at the ends and comes back from beyond them", () => {
    expect(nextZoomStep(200, 1)).toBeNull();
    expect(nextZoomStep(50, -1)).toBeNull();
    expect(nextZoomStep(240, -1)).toBe(200);
    expect(nextZoomStep(30, 1)).toBe(50);
  });
});

describe("imagePercent", () => {
  const box = { width: 500, height: 400 };

  it("fits the width or the page without enlarging", () => {
    expect(imagePercent("width", { width: 1000, height: 2000 }, box)).toBe(50);
    expect(imagePercent("page", { width: 1000, height: 2000 }, box)).toBe(20);
    expect(imagePercent("width", { width: 100, height: 100 }, box)).toBe(100);
  });

  it("keeps a chosen percentage", () => {
    expect(imagePercent(200, { width: 100, height: 100 }, box)).toBe(200);
  });
});

describe("parsePageInput", () => {
  it("clamps a number and rejects anything else", () => {
    expect(parsePageInput(" 3 ", 12)).toBe(3);
    expect(parsePageInput("99", 12)).toBe(12);
    expect(parsePageInput("0", 12)).toBe(1);
    expect(parsePageInput("two", 12)).toBeNull();
    expect(parsePageInput("", 12)).toBeNull();
  });
});

describe("notesAction", () => {
  it("names the button for the notes there are", () => {
    expect(notesAction("d1", "none")).toEqual({ label: "Create Notes", href: "/library/d1/notes?create=1" });
    expect(notesAction("d1", "unfinished")).toEqual({ label: "Continue Notes", href: "/library/d1/notes" });
    expect(notesAction("d1", "ready")).toEqual({ label: "Open Notes", href: "/library/d1/notes" });
  });
});

describe("pdfAssetUrls", () => {
  it("serves everything from this origin", () => {
    expect(Object.values(pdfAssetUrls("https://example.test"))).toEqual([
      "https://example.test/pdfjs/cmaps/",
      "https://example.test/pdfjs/standard_fonts/",
      "https://example.test/pdfjs/wasm/",
      "https://example.test/pdfjs/iccs/",
      "https://example.test/pdfjs/images/",
    ]);
  });
});
