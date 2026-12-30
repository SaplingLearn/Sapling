// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { linkAddress, linkHTML, openAddress, pastedAddress, placeUnder, rangeRect, shownAddress } from "./links";

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

describe("a typed address", () => {
  it.each([
    ["example.com/a?b=1", "https://example.com/a?b=1"],
    ["http://example.com", "http://example.com"],
    ["  https://example.com  ", "https://example.com"],
    ["ana@example.com", "mailto:ana@example.com"],
    ["mailto:ana@example.com", "mailto:ana@example.com"],
  ])("%s is completed", (typed, href) => expect(linkAddress(typed)).toBe(href));

  it.each(["", "chapter", "two words", "https://", "javascript:alert(1)", "data:text/html,x"])(
    "%j is refused", typed => expect(linkAddress(typed)).toBe(""));
});

describe("the rest", () => {
  it("only a clipboard that is one web address becomes a link", () => {
    expect(pastedAddress("https://example.com/x\n")).toBe("https://example.com/x");
    expect(pastedAddress("see https://example.com")).toBe("");
    expect(pastedAddress("example.com")).toBe("");
  });

  it("shows an address without its scheme, and escapes a link's text", () => {
    expect(shownAddress("https://example.com/")).toBe("example.com");
    expect(linkHTML("https://a.co/?x=1&y=2", "<b>")).toBe('<a href="https://a.co/?x=1&amp;y=2">&lt;b&gt;</a>');
  });

  it("opens web and mail links in a new tab and nothing else", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const a = document.createElement("a");
    a.href = "javascript:alert(1)";
    openAddress(a);
    expect(open).not.toHaveBeenCalled();
    a.href = "https://example.com/";
    openAddress(a);
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  it("a caret with no rectangle takes its line's, never the page's corner", () => {
    const p = document.createElement("p");
    p.innerHTML = "<br>";
    p.getBoundingClientRect = () => rect(300, 400, 600, 28);
    const range = document.createRange();
    range.setStart(p, 0);
    range.getBoundingClientRect = () => rect(0, 0, 0, 0);
    expect(rangeRect(range)).toMatchObject({ left: 300, bottom: 428 });
  });

  it("stays inside the text column", () => {
    expect(placeUnder(rect(300, 400, 10, 28), rect(200, 100, 900, 900), 320)).toEqual({ x: 100, y: 328 });
    expect(placeUnder(rect(1090, 400, 10, 28), rect(200, 100, 900, 900), 320).x).toBe(580);
  });
});
