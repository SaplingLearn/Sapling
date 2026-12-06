// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { focusBlocked, focusTargetFor, focusWasLost, type FocusTargets } from "./focus";

const made: HTMLElement[] = [];
function el(tag: "button" | "textarea" = "button", attrs: Record<string, string> = {}): HTMLElement {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  document.body.append(node);
  made.push(node);
  return node;
}
afterEach(() => {
  for (const node of made.splice(0)) node.remove();
});

const targets = (over: Partial<FocusTargets> = {}): FocusTargets => ({
  selfExplain: null, continueButton: null, answer: null, checkMe: null, composer: null, typed: null, ...over,
});

describe("where focus goes after an answer", () => {
  it("prefers the \"why\" prompt, then Continue, then the card's answer, then Check me (A139)", () => {
    const [why, cont, answer, checkMe] = [el("textarea"), el(), el(), el()];
    expect(focusTargetFor("answered", targets({ selfExplain: why, continueButton: cont, answer, checkMe }))).toBe(why);
    expect(focusTargetFor("answered", targets({ continueButton: cont, answer, checkMe }))).toBe(cont);
    expect(focusTargetFor("answered", targets({ answer, checkMe }))).toBe(answer);
    expect(focusTargetFor("answered", targets({ checkMe }))).toBe(checkMe);
    expect(focusTargetFor("answered", targets())).toBeNull();
  });
});

describe("where focus goes after the other actions", () => {
  it("is the composer after a tutor turn and after the plan is approved", () => {
    const composer = el("textarea");
    expect(focusTargetFor("turn", targets({ composer }))).toBe(composer);
    expect(focusTargetFor("teaching", targets({ composer }))).toBe(composer);
  });

  it("is a posed written check's box after Check me, else the button", () => {
    const [typed, checkMe] = [el("textarea"), el()];
    expect(focusTargetFor("check-me", targets({ typed, checkMe }))).toBe(typed);
    expect(focusTargetFor("check-me", targets({ checkMe }))).toBe(checkMe);
  });

  it("is the card's answer after a check-in answer that left the item up", () => {
    const answer = el();
    expect(focusTargetFor("probe-answer", targets({ answer }))).toBe(answer);
    expect(focusTargetFor("probe-answer", targets())).toBeNull();
  });
});

describe("whether focus was lost", () => {
  it("counts nothing focused, the body, and a control the action disabled", () => {
    expect(focusWasLost(null, "turn", null)).toBe(true);
    expect(focusWasLost(document.body, "turn", null)).toBe(true);
    expect(focusWasLost(el("button", { disabled: "" }), "turn", null)).toBe(true);
  });

  it("counts the composer's own refocus after a written answer, but not after a turn", () => {
    const composer = el("textarea");
    expect(focusWasLost(composer, "answered", composer)).toBe(true);
    expect(focusWasLost(composer, "turn", composer)).toBe(false);
  });

  it("leaves focus alone when new content took it", () => {
    expect(focusWasLost(el(), "answered", el("textarea"))).toBe(false);
  });
});

describe("a target that cannot take focus yet", () => {
  it("is a disabled one, or one that says so", () => {
    expect(focusBlocked(el("button", { disabled: "" }))).toBe(true);
    expect(focusBlocked(el("button", { "aria-disabled": "true" }))).toBe(true);
    expect(focusBlocked(el())).toBe(false);
  });
});
