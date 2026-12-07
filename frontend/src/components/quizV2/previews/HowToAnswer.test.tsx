// @vitest-environment jsdom
/**
 * "How to answer" (Phase 3 step 4; spec §9.2).
 *
 * The rule that matters most here is the one that is easy to break by being
 * helpful: this panel must teach the TYPE and never the question. A preview
 * that reached for the item's payload would be a hint without the hint's
 * cost — and §9.2 is clear that help comes from the ladder, where it is
 * recorded and reduces what the answer earns.
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { HowToAnswer, frameAt, frameCount } from "./HowToAnswer";
import { PREVIEWS, previewFor } from "./definitions";

vi.mock("@/lib/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => true,
}));

afterEach(() => cleanup());

// ── every type is covered ───────────────────────────────────────────────────

it("covers all 26 question types, and the one variant answered differently", () => {
  // The handoff's `qtype-previews.js` has 27 keys: the 26 types and `rank`.
  expect(PREVIEWS).toHaveLength(27);
  expect(new Set(PREVIEWS.map((p) => p.type)).size).toBe(26);
  expect(PREVIEWS.filter((p) => !p.variant)).toHaveLength(26);
});

it("renders something for every type and variant", () => {
  for (const preview of PREVIEWS) {
    const { unmount } = render(<HowToAnswer type={preview.type} variant={preview.variant} />);
    expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent(preview.caption);
    unmount();
  }
});

it("falls back rather than crashing on a type it does not know", () => {
  // A type with no preview is a bug in the registry, not a reason the
  // student cannot answer the question.
  render(<HowToAnswer type="not_a_type" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent("press Check");
});

// ── it teaches the type, never the question ─────────────────────────────────

it("takes no payload, key or stem", () => {
  // The strongest version of "it cannot leak": there is no parameter to
  // leak through. If this signature ever grows one, the leak check that
  // guards hints would have to grow a twin here.
  const props = HowToAnswer.length;
  expect(props).toBe(1); // a single props object
  render(<HowToAnswer type="mc" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toBeInTheDocument();
});

it("says the same thing for two items of the same type", () => {
  const { container: a } = render(<HowToAnswer type="mc" />);
  const { container: b } = render(<HowToAnswer type="mc" />);
  expect(a.textContent).toBe(b.textContent);
});

// ── the captions ────────────────────────────────────────────────────────────

it("gives every type a caption and an answered rule", () => {
  for (const preview of PREVIEWS) {
    expect(preview.caption.length).toBeGreaterThan(10);
    expect(preview.answered.length).toBeGreaterThan(10);
  }
});

it("tells the student what Check needs", () => {
  render(<HowToAnswer type="fill" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent(/Check lights up/i);
});

it("mentions partial credit only where the type has it", () => {
  // §5: a student who reads "part marks" on a type that has none will think
  // they were marked down.
  expect(previewFor("sequence")?.partial).toBeTruthy();
  expect(previewFor("mc")?.partial).toBeUndefined();
  expect(previewFor("tf")?.partial).toBeUndefined();
});

it("never tells a student something is simple", () => {
  // They opened this panel. It was not simple.
  for (const preview of PREVIEWS) {
    const text = `${preview.caption} ${preview.answered} ${preview.partial ?? ""}`;
    expect(text).not.toMatch(/\b(simply|just|easy|obviously)\b/i);
  }
});

it("explains the calc half-credit rule the grader actually applies", () => {
  expect(previewFor("calc")?.partial).toMatch(/wrong unit/i);
});

it("tells a sequence student the starting order already counts", () => {
  // §4.17: `sequence` is answered from the moment it is shown, which
  // surprises people — Check is lit before they have touched anything.
  expect(previewFor("sequence")?.answered).toMatch(/straight away|starting order/i);
});

// ── rank: the variant with a preview of its own ─────────────────────────────

it("shows a rank question the rank preview, in the handoff's words", () => {
  // Without the variant, a "most variation first" question got the caption
  // for putting steps in the order they happen.
  const rank = previewFor("sequence", "sequence.rank");
  expect(rank?.caption).toBe("Drag to put the best choice first, then say why.");
  expect(rank?.scene).toBe("rank-and-reason");

  render(<HowToAnswer type="sequence" variant="sequence.rank" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent("then say why");
});

it("keeps the plain sequence preview for every other sequence question", () => {
  const plain = "Drag the cards into the right order.";
  expect(previewFor("sequence")?.caption).toBe(plain);
  expect(previewFor("sequence", null)?.caption).toBe(plain);
  // `sequence.time` is answered the way the type is, so it has no entry.
  expect(previewFor("sequence", "sequence.time")?.caption).toBe(plain);

  render(<HowToAnswer type="sequence" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent(plain);
});

it("falls back to the type for a variant with no preview of its own", () => {
  expect(previewFor("mc", "mc.multi")).toBe(previewFor("mc"));
  expect(previewFor("fill", "not.a.variant")).toBe(previewFor("fill"));
});

it("never lets a variant answer for another type", () => {
  // A mislabelled item must not show a multiple-choice student the ranking
  // panel: the type decides, and the variant only refines it.
  expect(previewFor("mc", "sequence.rank")).toBe(previewFor("mc"));
});

it("tells a rank student the same marking rules as sequence", () => {
  // The two variants are graded identically (`types/sequence.py`); only
  // the prompt differs. A different rule here would be a promise the
  // grader does not keep.
  const rank = previewFor("sequence", "sequence.rank");
  const plain = previewFor("sequence");
  expect(rank?.answered).toBe(plain?.answered);
  expect(rank?.partial).toBe(plain?.partial);
});

it("ends the rank scene on the written reason, in the new order", () => {
  // Reduced motion (mocked on for this file) holds the last frame, which
  // has to be the whole answer: the moved row first, and the reason.
  render(<HowToAnswer type="sequence" variant="sequence.rank" />);
  const scene = screen.getByTestId("quiz-v2-preview-scene");
  expect(scene.dataset.frame).toBe(String(frameCount("rank-and-reason") - 1));
  expect(scene).toHaveTextContent("Why first?");
  expect(scene).toHaveTextContent(/1.*2.*3/);
});

it("walks the rank scene through pick up, move, then reason", () => {
  expect(frameCount("rank-and-reason")).toBe(4);
  expect(frameAt("rank-and-reason", 3)).toBe(3);
  expect(frameAt("rank-and-reason", 4)).toBe(0);
});

// ── the loop ────────────────────────────────────────────────────────────────

it("loops back to the first frame", () => {
  const count = frameCount("write");
  expect(frameAt("write", 0)).toBe(0);
  expect(frameAt("write", count)).toBe(0);
});

it("reaches its last frame", () => {
  const count = frameCount("drag-to-targets");
  expect(frameAt("drag-to-targets", count - 1)).toBe(count - 1);
});

it("holds the answered frame when motion is reduced", () => {
  // The end frame is the one that teaches; the motion is how you get there.
  // (`usePrefersReducedMotion` is mocked true for this whole file.)
  render(<HowToAnswer type="mc" />);
  const scene = screen.getByTestId("quiz-v2-preview-scene");
  expect(scene.dataset.frame).toBe(String(frameCount("pick-one") - 1));
});

it("hides the scene from screen readers", () => {
  // Two moving bars narrated aloud is noise; the caption below is the
  // accessible version of the same information.
  render(<HowToAnswer type="mc" />);
  expect(screen.getByTestId("quiz-v2-preview-scene")).toHaveAttribute("aria-hidden", "true");
});

it("names the type when it is given one", () => {
  render(<HowToAnswer type="mc" typeName="Multiple choice" />);
  expect(screen.getByTestId("quiz-v2-type-preview")).toHaveTextContent("Multiple choice");
});

// ── tied to the backend catalog ─────────────────────────────────────────────

it("has a preview for exactly the types the backend serves", () => {
  // The catalog is the backend's (`services/quiz_v2/catalog.py`). A type
  // added there with no preview here means a student meets an interaction
  // they have never seen and has no way to ask how it works — and nothing
  // would fail until they did.
  const catalog = [
    "mc", "tf", "fill", "short",
    "data", "passage", "design", "scenario", "why", "case",
    "explain", "connect", "compare", "flaw", "dialogue",
    "label", "sequence", "sketch", "sort", "highlight", "position",
    "calc", "steps", "manip", "predict", "build",
  ];
  const defaults = PREVIEWS.filter((p) => !p.variant);
  expect(defaults.map((p) => p.type).sort()).toEqual([...catalog].sort());
});

it("names only variants the backend serves, under the type that owns them", () => {
  // `catalog.py`'s VARIANTS. A variant key spelled differently here would
  // never match an item's `variant`, and the preview would silently never
  // show.
  const variants: Record<string, string[]> = {
    mc: ["mc.single", "mc.multi", "mc.tf_calc"],
    tf: ["tf.calc"],
    sequence: ["sequence.time", "sequence.rank"],
    fill: ["fill.single", "fill.multi"],
  };
  const named = PREVIEWS.filter((p) => p.variant);
  expect(named.map((p) => p.variant)).toEqual(["sequence.rank"]);
  for (const preview of named) {
    expect(variants[preview.type]).toContain(preview.variant);
  }
});
