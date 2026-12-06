// @vitest-environment jsdom
/**
 * The numbers the design states, pinned (handoff §3.3, §4.3, §6.4).
 *
 * Every value here was MEASURED off the prototype at 1:1 — it renders
 * itself scaled to fit a reviewer panel, so it has to be opened at
 * 1708×924 for its own transform to be 1, and every comparison made
 * before that was against a 0.88 copy. The harness that takes the
 * measurements is `e2e/design/measure.mjs`; this file is the subset a
 * unit test can hold, so a refactor cannot quietly walk them back.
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
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    expect(twStyle(screen.getByTestId("opt")).borderRadius).toBe("14px");
  });

  it("is 60px tall with the design's 12/18 inset", () => {
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    const row = twStyle(screen.getByTestId("opt"));
    expect(row.minHeight).toBe("60px");
    expect(row.paddingTop).toBe("12px");
    expect(row.paddingLeft).toBe("18px");
  });

  it("draws a 1px hairline, which is what the design draws", () => {
    // 1.5px is the raised-surface border (§4.3) and belongs on the keys,
    // not on a row the design measures at 1.
    render(<OptionRow letter="A" text="Cohesin" state="default" testid="opt" />);
    expect(twStyle(screen.getByTestId("opt")).borderWidth).toBe("1px");
  });
});

describe("the raised key (§4.3: primary buttons are 14)", () => {
  it("is radius 14 at every size", () => {
    const { rerender } = render(<Raised size="sm">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).borderRadius).toBe("14px");
    rerender(<Raised size="lg">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).borderRadius).toBe("14px");
  });

  it("is 56px tall at `lg`, the height the footer keys measure", () => {
    render(<Raised size="lg">Check</Raised>);
    expect(twStyle(screen.getByRole("button")).height).toBe("56px");
  });
});

describe("the chip (§4.3: pills are 999)", () => {
  it("is a 36px pill on an 11px left inset", () => {
    render(<Pill testid="chip">Mitosis</Pill>);
    const chip = twStyle(screen.getByTestId("chip"));
    expect(chip.height).toBe("36px");
    expect(chip.paddingLeft).toBe("11px");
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
