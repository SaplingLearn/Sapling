// @vitest-environment jsdom
/**
 * The numbers this design states, pinned (handoff §3.3, §4.3, §6.4).
 *
 * The RADII and the COPY are the prototype's, measured off it at 1:1 — it
 * renders itself scaled to fit a reviewer panel, so it has to be opened at
 * 1708×924 for its own transform to be 1, and every comparison made before
 * that was against a 0.88 copy. The harness that takes the measurements is
 * `e2e/design/measure.mjs`.
 *
 * The SIZES are not. The owner rejected the prototype's absolute heights
 * on 2026-12-06: the question column is a fixed 1000px, so 1708 is the
 * only width where 56px keys and 60px rows are the proportion that was
 * drawn, and at a real laptop width they left the question nowhere to go.
 * They are sized against the app around them instead — `.btn--lg` in
 * `styles/components.css` is 39px — and the reasoning is in `kit.tsx`.
 * So the heights below are pinned to THAT decision; the radii are still
 * pinned to the prototype.
 *
 * It asserts SHAPE and COPY, not behaviour: the behaviour tests live
 * beside each component and this would only duplicate them. What it
 * catches is the class rename, the "tidy this to a token" pass and the
 * merge that puts `rounded-xl` back on an answer row — the kind of
 * change that is invisible in review and obvious on screen.
 */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

import { Pill, Raised } from "./kit";
import { WagerTrack } from "./SessionFooter";
import { QuizProgress, WAGERS } from "./SessionChrome";
import { OptionRow } from "./types/OptionRow";

// This suite renders the same component several times to compare states,
// and the repo's vitest setup does not auto-clean between cases.
afterEach(cleanup);

describe("the answer row (§4.3: answer cards are 14)", () => {
  it("is radius 14, not the 22 the token scale's `xl` would give it", () => {
    // A constant, not a ratio: the handoff draws this row at 60, 54 and 48
    // and keeps 14 on all three.
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    expect(twStyle(screen.getByTestId("opt")).borderRadius).toBe("14px");
  });

  it("is the handoff's COMPACT row: 48px on a 9/14 inset, not 60 on 12/18", () => {
    // The handoff draws this row at three densities and 48 is the one for
    // a screen carrying something under the options — which is most of
    // them. Six rows stack down a ~700px question area, so the 12px saved
    // per row is 72px, and it goes BETWEEN the rows (`shared.tsx` sets the
    // gap to 16) where it does the work of telling four options apart.
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    const row = twStyle(screen.getByTestId("opt"));
    expect(row.minHeight).toBe("48px");
    expect(row.paddingTop).toBe("9px");
    expect(row.paddingLeft).toBe("14px");
  });

  it("draws a 1px hairline, which is what the design draws", () => {
    // 1.5px is the raised-surface border (§4.3) and belongs on the keys,
    // not on a row the design measures at 1.
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    expect(twStyle(screen.getByTestId("opt")).borderWidth).toBe("1px");
  });
});

describe("the raised key (§4.3: primary buttons are 14)", () => {
  // PR 3 (build manual §1b, override 1) restores the handoff's raised key.
  // Until then this PR ships the house `.btn` shape, so the two assertions
  // below are the SPEC for that PR rather than a description of this one.
  // Marked `skip`, not deleted: they are §4.3's numbers, and deleting them
  // would lose the only machine-checkable record of what to restore.
  it.skip("is radius 12 at every size — the handoff's number for a 40px key", () => {
    // 14 is the 56px key's radius; this one is 40, and the handoff spells
    // out 12 for it. A key is not a row (the row keeps 14).
    const { rerender } = render(<Raised size="sm">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).borderRadius).toBe("12px");
    rerender(<Raised size="lg">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).borderRadius).toBe("12px");
  });

  it.skip("is drawn with a 2px edge, which is what makes it a rectangle", () => {
    // `border:2px solid rgba(42,39,31,0.14)` on every footer key in the
    // handoff. The build shipped a 1px hairline, and a hairline under a
    // soft corner reads as a pill however the radius is tuned.
    render(<Raised size="lg">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).borderWidth).toBe("2px");
  });

  it("is 40px tall at `lg` — Sapling's large button, not the prototype's 56", () => {
    // `.btn--lg` is 39px (9px inset, 14px text). A student moving from the
    // study guide to a quiz should not feel the controls grow; the extra
    // pixel is this key standing off the page.
    render(<Raised size="lg">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).height).toBe("40px");
  });

  it("stays under the house large button at every size", () => {
    // The guard the 56px key needed and did not have: `md` was 44 and
    // `sm` was 36, so the quiz's SMALL key matched the app's medium one.
    const { rerender } = render(<Raised size="sm">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).height).toBe("32px");
    rerender(<Raised size="md">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).height).toBe("36px");
  });
});

describe("the chip (§4.3: pills are 999)", () => {
  it("is a 28px pill with the simulation's 14px insets and 14px/600 label", () => {
    // It LABELS the question rather than competing with it, so it sits a
    // step under the smallest key. At the prototype's 36 it was the same
    // height as the app's default button and read as one. The height is
    // the one thing that differs from `Quiz Simulation.dc.html`:219.
    render(<Pill testid="chip">Lecture 4, slide 12</Pill>);
    const chip = twStyle(screen.getByTestId("chip"));
    expect(chip.height).toBe("28px");
    expect(chip.paddingLeft).toBe("14px");
    expect(chip.paddingRight).toBe("14px");
    expect(chip.gap).toBe("7px");
    expect(chip.fontSize).toBe("14px");
    expect(chip.fontWeight).toBe("600");
  });

  it("the concept chip: a 12px dot 11px in, 8px from a 15px/700 name", () => {
    // :218. The dot is what makes a chip the concept chip.
    render(<Pill testid="chip" dot="#6b8f3a">Mitosis</Pill>);
    const node = screen.getByTestId("chip");
    const chip = twStyle(node);
    expect(chip.height).toBe("28px");
    expect(chip.paddingLeft).toBe("11px");
    expect(chip.paddingRight).toBe("14px");
    expect(chip.gap).toBe("8px");
    expect(chip.fontSize).toBe("15px");
    expect(chip.fontWeight).toBe("700");
    const dot = twStyle(node.firstElementChild as HTMLElement);
    expect(dot.width).toBe("12px");
    expect(dot.height).toBe("12px");
  });
});

describe("the progress label (§3.3)", () => {
  it('says which question you are ON, one-indexed, not a score', () => {
    render(<QuizProgress done={0} total={28} />);
    // "0 of 28" was the old wording and read as a mark out of 28.
    expect(screen.getByText("Question 1 of 28")).toBeInTheDocument();
  });

  it("never runs past the total on the last question", () => {
    render(<QuizProgress done={28} total={28} />);
    expect(screen.getByText("Question 28 of 28")).toBeInTheDocument();
  });
});

describe("the wager (§6.4)", () => {
  it('captions the track "Set before you check" until one is chosen', () => {
    render(<WagerTrack value={null} onChange={() => {}} />);
    expect(screen.getByTestId("quiz-v2-wager-caption")).toHaveTextContent(
      "Set before you check",
    );
  });

  it("says nothing once one is chosen, rather than inventing a stake", () => {
    // The design prints "+10 / −5" and friends here. Those are the OLD
    // per-answer XP rules; §6.4 withholds them until the owner writes
    // mastery-XP copy, so the line goes quiet instead.
    render(<WagerTrack value="certain" onChange={() => {}} />);
    expect(screen.getByTestId("quiz-v2-wager-caption")).toHaveTextContent("");
  });

  it("tells the student when a hint took the choice away", () => {
    render(<WagerTrack value="unsure" onChange={() => {}} hinted />);
    expect(screen.getByTestId("quiz-v2-wager-caption")).toHaveTextContent(
      "Hints used: wager set to Unsure.",
    );
  });

  it("carries no stake text at all, on any option", () => {
    // A field that does not exist cannot be rendered by accident. This is
    // the guard on §6.4's instruction, not a styling check.
    for (const wager of WAGERS) {
      expect(wager).not.toHaveProperty("stake");
    }
  });
});
