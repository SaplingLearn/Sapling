// @vitest-environment jsdom
/**
 * A page's back link honours `?return=` (lib/returnTarget.ts): opened from
 * the Tutor it goes back to the exact place there; otherwise it is the page's
 * own (Flashcards, the study guide reader), or none (Notetaker, Library).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const navHidden = vi.hoisted(() => ({ paths: new Set<string>() }));
vi.mock("@/lib/useNavHidden", () => ({ useIsNavHidden: () => (path: string) => navHidden.paths.has(path.split(/[?#]/)[0]) }));

import { ReturnBackLink } from "./ReturnBackLink";

const at = (url: string) => window.history.replaceState(null, "", url);
const link = () => screen.queryByTestId("back-link");

afterEach(() => { cleanup(); at("/"); navHidden.paths = new Set(); });

describe("ReturnBackLink", () => {
  it("is the page's own link with no return", () => {
    at("/flashcards?course=cs");
    render(<ReturnBackLink href="/study?course=cs" label="Study" />);
    expect([link()?.getAttribute("href"), link()?.textContent?.trim()]).toEqual(["/study?course=cs", "Study"]);
  });

  it("goes back to the exact place in the Tutor it was opened from", () => {
    at(`/flashcards?course=cs&return=${encodeURIComponent("/learn?course=cs&view=course")}`);
    render(<ReturnBackLink href="/study?course=cs" label="Study" />);
    expect([link()?.getAttribute("href"), link()?.textContent?.trim()]).toEqual(["/learn?course=cs&view=course", "Tutor"]);
  });

  it("is nothing on a page with no back link of its own, until a return names one", () => {
    at("/library");
    const { unmount } = render(<ReturnBackLink />);
    expect(link()).toBeNull();
    unmount();
    at(`/library?return=${encodeURIComponent("/learn?resume=s1")}`);
    render(<ReturnBackLink />);
    expect(link()?.getAttribute("href")).toBe("/learn?resume=s1");
  });

  it("ignores a return off this site, or to a place the student's flags hide", () => {
    at(`/library?return=${encodeURIComponent("https://evil.example/")}`);
    const { unmount } = render(<ReturnBackLink href="/study" label="Study" />);
    expect(link()?.getAttribute("href")).toBe("/study");
    unmount();
    navHidden.paths = new Set(["/learn"]);
    at(`/library?return=${encodeURIComponent("/learn?resume=s1")}`);
    render(<ReturnBackLink />);
    expect(link()).toBeNull();
  });
});
