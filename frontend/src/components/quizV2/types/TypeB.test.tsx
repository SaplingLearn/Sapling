// @vitest-environment jsdom
/**
 * Exam-style types (Phase 3 step 6; spec §4.5–§4.10).
 *
 * Two things run through these. Every part stands alone, so a wrong answer
 * on part 1 never blocks part 2 — and every part must be answered before
 * Check, because §4.10 averages the parts and submitting with one blank
 * throws that part's mark away for nothing.
 *
 * And a `data` chart is drawn from data with a real text description. A
 * chart a student cannot see is a question they cannot answer, and "chart"
 * as the alt text is the same as nothing.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

import { Chart, describeChart, parseChart } from "./Chart";
import {
  CaseQuestion,
  DataQuestion,
  DesignQuestion,
  PassageQuestion,
  ScenarioQuestion,
  WhyQuestion,
  caseAnswered,
  dataAnswered,
  designAnswered,
  passageAnswered,
  scenarioAnswered,
  whyAnswered,
} from "./TypeB";
import { rendererFor } from "./index";
import { acrossFor } from "./shared";

afterEach(() => cleanup());

const CHART = {
  kind: "bar",
  title: "Rate by temperature",
  series: [{ name: "Rate", values: [2, 5, 9] }],
  categories: ["10°C", "20°C", "30°C"],
  units: "mmol/s",
};

// ── the chart (§4.5) ────────────────────────────────────────────────────────

it("parses a well-formed chart", () => {
  const chart = parseChart(CHART);
  expect(chart?.kind).toBe("bar");
  expect(chart?.series[0].values).toEqual([2, 5, 9]);
});

it("refuses a chart kind it cannot draw", () => {
  expect(parseChart({ ...CHART, kind: "pie" })).toBeNull();
});

it("refuses a chart with no numbers in it", () => {
  expect(parseChart({ ...CHART, series: [{ name: "x", values: ["a", "b"] }] })).toBeNull();
});

it("describes the chart with its actual values", () => {
  // A summary ("the rate rises") would answer part of the question. §4.5
  // asks the student to READ the data, and a sighted student reads the
  // numbers off the bars.
  const text = describeChart(parseChart(CHART)!);
  expect(text).toContain("10°C: 2 mmol/s");
  expect(text).toContain("30°C: 9 mmol/s");
  expect(text).toContain("Rate by temperature");
});

it("labels the drawing with that description", () => {
  render(<Chart chart={parseChart(CHART)!} />);
  expect(screen.getByRole("img").getAttribute("aria-label")).toContain("20°C: 5");
});

it("draws each bar at its value, against a box with a height", () => {
  // The bug this pins: the bars were sized with a percentage height, and
  // a percentage resolves against the PARENT'S height. The row was
  // `items-end`, which sizes a column to its content instead of
  // stretching it, so there was no height to be a percentage of. Every
  // bar came out 0px. A data question rendered as a caption, two axis
  // labels and 144px of nothing — and the data IS the question.
  render(<Chart chart={parseChart(CHART)!} />);
  const row = screen.getByTestId("quiz-v2-chart-bar");
  const bars = [...row.querySelectorAll<HTMLElement>("[style*=height]")];
  expect(bars).toHaveLength(3);

  // 2, 5 and 9 against a max of 9.
  expect(bars.map((b) => b.style.height)).toEqual([
    `${(2 / 9) * 100}%`,
    `${(5 / 9) * 100}%`,
    "100%",
  ]);

  // Each bar is laid out against a track that HAS a height: the track
  // grows to fill the row, and the bar is positioned inside it.
  for (const bar of bars) {
    expect(twStyle(bar).position).toBe("absolute");
    expect(twStyle(bar.parentElement!).flexGrow).toBe("1");
  }
  // And nothing between the row and the track shrinks to its content:
  // one `items-end` anywhere on that path and the chain of definite
  // heights breaks, which is how the bars collapsed in the first place.
  for (const box of [row, ...row.querySelectorAll('[data-testid="quiz-v2-chart-group"]')]) {
    expect(twStyle(box).alignItems).not.toBe("flex-end");
  }
});

it("writes each bar's value on the bar, not at the top of the plot", () => {
  // The number headed its column, so a short bar's value floated far over
  // it, on one line with every other bar's. It sits where its bar ends.
  render(<Chart chart={parseChart(CHART)!} />);
  const values = screen.getAllByTestId("quiz-v2-chart-value");
  const fills = screen.getAllByTestId("quiz-v2-chart-fill");
  expect(values.map((v) => v.textContent)).toEqual(["2", "5", "9"]);
  values.forEach((value, i) => {
    expect(value.parentElement).toBe(fills[i].parentElement);
    expect(twStyle(value).position).toBe("absolute");
    expect(value.style.bottom).toBe(fills[i].style.height);
  });
});

it("does not describe a table twice", () => {
  // A table is already readable; a parallel description would have a screen
  // reader say every number twice.
  render(<Chart chart={parseChart({ ...CHART, kind: "table" })!} />);
  expect(screen.queryByTestId("quiz-v2-chart-description")).toBeNull();
  expect(screen.getByTestId("quiz-v2-chart-table")).toBeInTheDocument();
});

it("draws a table as a real table with row and column headers", () => {
  render(<Chart chart={parseChart({ ...CHART, kind: "table" })!} />);
  expect(screen.getAllByRole("columnheader").length).toBeGreaterThan(1);
  expect(screen.getByRole("rowheader")).toHaveTextContent("Rate");
});

it("says so when the chart cannot be drawn rather than showing an empty frame", () => {
  render(<DataQuestion payload={{ chart: { kind: "pie" }, options: ["a"] }} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-chart-missing")).toHaveTextContent("report the question");
});

// ── data (§4.5) ─────────────────────────────────────────────────────────────

it("needs a choice on a single-part data question", () => {
  expect(dataAnswered({ selected: 0 }, { chart: CHART, options: ["a"] })).toBe(true);
  expect(dataAnswered(null, { chart: CHART, options: ["a"] })).toBe(false);
});

it("needs every part on a multi-part data question", () => {
  const payload = { chart: CHART, parts: [{}, {}] };
  expect(dataAnswered({ parts: { "0": 1 } }, payload)).toBe(false);
  expect(dataAnswered({ parts: { "0": 1, "1": 0 } }, payload)).toBe(true);
});

// ── passage (§4.6) ──────────────────────────────────────────────────────────

const PASSAGE = {
  source_label: "Darwin, 1859",
  sentences: ["One sentence.", "Another sentence.", "A third."],
  paragraph_starts: [0, 2],
  parts: [
    { kind: "choice", prompt: "What does it claim?", options: ["A", "B"] },
    { kind: "evidence", prompt: "Which sentence shows that?" },
  ],
};

it("shows the source and every sentence", () => {
  render(<PassageQuestion payload={PASSAGE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-passage")).toHaveTextContent("Darwin, 1859");
  expect(screen.getByTestId("quiz-v2-sentence-1")).toHaveTextContent("Another sentence.");
});

it("records the sentence a student picks as evidence", () => {
  const onDraft = vi.fn();
  render(<PassageQuestion payload={PASSAGE} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-sentence-2"));
  expect(onDraft).toHaveBeenCalledWith({ parts: { "1": 2 } });
});

it("marks the chosen sentence as pressed", () => {
  render(<PassageQuestion payload={PASSAGE} draft={{ parts: { "1": 2 } }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-sentence-2")).toHaveAttribute("aria-pressed", "true");
});

it("stops the source being clickable once the answer is in", () => {
  render(<PassageQuestion payload={PASSAGE} draft={{ parts: { "1": 2 } }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-sentence-2").tagName).toBe("SPAN");
});

it("needs both the choice and the evidence", () => {
  expect(passageAnswered({ parts: { "0": 1 } }, PASSAGE)).toBe(false);
  expect(passageAnswered({ parts: { "0": 1, "1": 2 } }, PASSAGE)).toBe(true);
});

it("counts sentence 0 as a real evidence pick", () => {
  // The zero-index trap again: the first sentence is a common answer.
  expect(passageAnswered({ parts: { "0": 0, "1": 0 } }, PASSAGE)).toBe(true);
});

// ── design (§4.7) ───────────────────────────────────────────────────────────

const DESIGN = {
  stem: "A student tests whether light affects growth.",
  roles: [
    { key: "iv", prompt: "What is changed?", options: ["Light", "Height"] },
    { key: "dv", prompt: "What is measured?", options: ["Light", "Height"] },
  ],
};

it("asks every role and needs all of them", () => {
  render(<DesignQuestion payload={DESIGN} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-role-iv")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-role-dv")).toBeInTheDocument();
  expect(designAnswered({ roles: { iv: 0 } }, DESIGN)).toBe(false);
  expect(designAnswered({ roles: { iv: 0, dv: 1 } }, DESIGN)).toBe(true);
});

it("shows the design stem above the roles", () => {
  render(<DesignQuestion payload={DESIGN} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-stem")).toHaveTextContent("whether light affects growth");
});

it("keeps the other roles when one is answered", () => {
  const onDraft = vi.fn();
  render(<DesignQuestion payload={DESIGN} draft={{ roles: { iv: 0 } }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-role-dv-option-1"));
  expect(onDraft).toHaveBeenCalledWith({ roles: { iv: 0, dv: 1 } });
});

// ── scenario (§4.8) ─────────────────────────────────────────────────────────

it("needs six words before Check", () => {
  expect(scenarioAnswered({ text: "one two three four five" })).toBe(false);
  expect(scenarioAnswered({ text: "one two three four five six" })).toBe(true);
});

it("says how many more words are needed rather than leaving Check dark", () => {
  // A student staring at a disabled button with no reason given will think
  // the quiz is broken. Some do.
  render(
    <ScenarioQuestion payload={{ stem: "s", prompt: "p" }} draft={{ text: "one two" }} onDraft={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-scenario-words")).toHaveTextContent("4 more words");
});

it("keeps the dictated flag when the student types after dictating", () => {
  // §13 counts dictated answers; quietly clearing the flag would make that
  // count wrong, which is worse than not having it.
  const onDraft = vi.fn();
  render(
    <ScenarioQuestion
      payload={{ stem: "s" }}
      draft={{ text: "spoken", dictated: true }}
      onDraft={onDraft}
    />,
  );
  fireEvent.change(screen.getByTestId("quiz-v2-scenario-input"), {
    target: { value: "spoken and typed" },
  });
  expect(onDraft).toHaveBeenCalledWith({ text: "spoken and typed", dictated: true });
});

// ── why (§4.9) ──────────────────────────────────────────────────────────────

const WHY = { options: ["Up", "Down"], reasons: ["Because A", "Because B"] };

it("needs both the answer and the reason", () => {
  // §4.9 scores answer-right-reason-wrong at 0.5, so submitting with no
  // reason throws away half the mark for nothing.
  expect(whyAnswered({ answer: 0 })).toBe(false);
  expect(whyAnswered({ answer: 0, reason: 1 })).toBe(true);
});

it("labels the second list as the reason", () => {
  // "Right answer, wrong reason" only reads as a sentence if the student
  // picked something the screen called a reason.
  render(<WhyQuestion payload={WHY} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-why")).toHaveTextContent("Because…");
});

it("keeps the answer when the reason changes", () => {
  const onDraft = vi.fn();
  render(<WhyQuestion payload={WHY} draft={{ answer: 1 }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-why-reason-option-0"));
  expect(onDraft).toHaveBeenCalledWith({ answer: 1, reason: 0 });
});

// ── case (§4.10) ────────────────────────────────────────────────────────────

const CASE = {
  stem: "A patient presents with…",
  parts: [
    { prompt: "What is it?", options: ["A", "B"] },
    { prompt: "Why?", written: true },
  ],
};

it("mixes chosen and written parts", () => {
  render(<CaseQuestion payload={CASE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-case-part-0")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-case-part-1-input")).toBeInTheDocument();
});

it("needs every part, chosen or written", () => {
  expect(caseAnswered({ parts: { "0": 1 } }, CASE)).toBe(false);
  expect(caseAnswered({ parts: { "0": 1, "1": "because" } }, CASE)).toBe(true);
});

it("does not count an empty written part", () => {
  expect(caseAnswered({ parts: { "0": 1, "1": "  " } }, CASE)).toBe(false);
});

it("treats a part with no options as written", () => {
  expect(caseAnswered({ parts: { "0": "words" } }, { parts: [{ prompt: "p" }] })).toBe(true);
});

it("names the parts for the student, the way the design names them", () => {
  // "Part A", not "1." — the simulation's own label (`"Part " + "ABC"[i]`).
  render(<CaseQuestion payload={CASE} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-case")).toHaveTextContent("Part A");
  expect(screen.getByTestId("quiz-v2-case")).toHaveTextContent("Part B");
});

it("tells a screen reader which part each group belongs to", () => {
  // The head row is two elements, so a group announced by its prompt
  // alone would lose the part it sits under.
  render(<CaseQuestion payload={CASE} draft={null} onDraft={vi.fn()} />);
  expect(
    screen.getByRole("radiogroup", { name: `Part A. ${CASE.parts[0].prompt}` }),
  ).toBeInTheDocument();
});

// ── registry ────────────────────────────────────────────────────────────────

it("routes every exam-style type to its own renderer", () => {
  for (const type of ["data", "passage", "design", "scenario", "why", "case"]) {
    expect(rendererFor(type).type).toBe(type);
  }
});

it("treats a part-less payload as unanswerable rather than answered", () => {
  // "Every part is answered" is vacuously true over zero parts, which would
  // light Check on a question with nothing to answer.
  expect(caseAnswered({ parts: {} }, { parts: [] })).toBe(false);
  expect(passageAnswered({ parts: {} }, { parts: [] })).toBe(false);
  expect(designAnswered({ roles: {} }, { roles: [] })).toBe(false);
});

// ── the look of the states (slice 4) ────────────────────────────────────────

it("holds a scenario answer to 2,000 characters and shows the counter the frame draws", () => {
  const onDraft = vi.fn();
  render(<ScenarioQuestion payload={{ stem: "s" }} draft={{ text: "one two three four five six" }} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-scenario-words")).toHaveTextContent("6 words");
  fireEvent.change(screen.getByTestId("quiz-v2-scenario-input"), {
    target: { value: "a".repeat(2600) },
  });
  expect(onDraft).toHaveBeenCalledWith({ text: "a".repeat(2000) });
});

it("shows a scenario answer as left, with no model answer, until the final Check", () => {
  render(
    <ScenarioQuestion payload={{ stem: "s" }} draft={{ text: "a b c d e f" }} onDraft={vi.fn()} locked />,
  );
  const box = screen.getByTestId("quiz-v2-scenario-input");
  expect(box).toHaveAttribute("readonly");
  expect(box).toHaveAttribute("data-mark", "none");
  expect(screen.queryByTestId("quiz-v2-scenario-model")).toBeNull();
});

it("marks a wrong scenario answer and reveals the model answer", () => {
  render(
    <ScenarioQuestion
      payload={{ stem: "s" }}
      draft={{ text: "a b c d e f" }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { model_answer: "Pairing fails." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-scenario-input")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-scenario-model")).toHaveTextContent("Model answerPairing fails.");
});

const PASSAGE_EVIDENCE = {
  sentences: ["One.", "Two.", "Three."],
  parts: [{ kind: "evidence", prompt: "Cite it" }],
};

it("keeps the chosen sentence highlighted once locked, unmarked on a try-again", () => {
  render(
    <PassageQuestion payload={PASSAGE_EVIDENCE} draft={{ parts: { "0": 1 } }} onDraft={vi.fn()} locked />,
  );
  const picked = screen.getByTestId("quiz-v2-sentence-1");
  expect(picked).toHaveAttribute("data-chosen", "true");
  expect(picked).not.toHaveAttribute("data-mark");
  expect(screen.getByTestId("quiz-v2-sentence-2")).not.toHaveAttribute("data-mark");
});

it("marks a wrong evidence sentence coral and underlines the cited one on the final Check", () => {
  render(
    <PassageQuestion
      payload={PASSAGE_EVIDENCE}
      draft={{ parts: { "0": 1 } }}
      onDraft={vi.fn()}
      locked
      // The key's own shape for an evidence part (`types/passage.py`).
      result={{ outcome: "wrong", key: { parts: [{ sentence: 2, also_accept: [] }] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-sentence-1")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-sentence-2")).toHaveAttribute("data-mark", "key");
  // And the sentence is written out under the part, once.
  expect(screen.getByTestId("quiz-v2-evidence-0-answer")).toHaveTextContent("Three.");
});

it("marks a right evidence sentence green", () => {
  render(
    <PassageQuestion
      payload={PASSAGE_EVIDENCE}
      draft={{ parts: { "0": 2 } }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct", key: { parts: [{ correct: 2 }] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-sentence-2")).toHaveAttribute("data-mark", "right");
});

it("locks the design groups while checking and marks nothing without a result", () => {
  render(
    <DesignQuestion
      payload={{ stem: "s", roles: [{ key: "iv", prompt: "Change?", options: ["A", "B"] }] }}
      draft={{ roles: { iv: 0 } }}
      onDraft={vi.fn()}
      locked
    />,
  );
  expect(screen.getByTestId("quiz-v2-role-iv-option-0")).toHaveAttribute("aria-disabled", "true");
  expect(screen.queryByRole("img")).toBeNull();
});

it("holds a written case part to 2,000 characters", () => {
  const onDraft = vi.fn();
  render(
    <CaseQuestion
      payload={{ stem: "s", parts: [{ prompt: "Explain", written: true }] }}
      draft={null}
      onDraft={onDraft}
    />,
  );
  fireEvent.change(screen.getByTestId("quiz-v2-case-part-0-input"), {
    target: { value: "b".repeat(2300) },
  });
  expect(onDraft).toHaveBeenCalledWith({ parts: { "0": "b".repeat(2000) } });
});

it("sets a design role's three choices side by side, as the frame does", () => {
  render(
    <DesignQuestion
      draft={null}
      onDraft={vi.fn()}
      payload={{
        stem: "A lab wants to count cells.",
        roles: [
          { key: "method", prompt: "Method", options: ["Stain", "Sort", "Count"] },
          { key: "control", prompt: "Control", options: ["None", "Blank"] },
        ],
      }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-role-method").className).toContain("grid-cols-3");
  expect(screen.getByTestId("quiz-v2-role-control").className).not.toContain("grid-cols-3");
});

it("stacks a role's choices when they are phrases, which three across broke into three lines each", () => {
  render(
    <DesignQuestion
      draft={null}
      onDraft={vi.fn()}
      payload={{
        stem: "A lab tests whether Drug X blocks anaphase.",
        roles: [
          {
            key: "iv",
            prompt: "Independent variable",
            options: ["Presence of Drug X", "Number of cells in anaphase", "Incubation temperature"],
          },
        ],
      }}
    />,
  );
  const group = screen.getByTestId("quiz-v2-role-iv");
  expect(group.className).toContain("grid-cols-1");
  expect(group.className).not.toContain("grid-cols-3");
  expect(group.className).not.toContain("grid-cols-2");
});

it("shares a row only between short options, and only in full rows", () => {
  // Three short: three across, where three are allowed.
  expect(acrossFor(["Drug X", "Control", "Neither"], 3)).toBe(3);
  // Never an option alone on the last row.
  expect(acrossFor(["Drug X", "Control", "Neither"], 2)).toBe(1);
  expect(acrossFor(["One", "Two", "Three", "Four"], 3)).toBe(2);
  // A phrase fits a column of two and not a column of three.
  expect(acrossFor(["Presence of Drug X", "Incubation temperature"], 3)).toBe(2);
  // A sentence stacks whatever is asked for.
  const sentence = "Two gametes get an extra chromosome and two get none";
  expect(acrossFor([sentence, "All four gametes are normal"], 2)).toBe(1);
  expect(acrossFor(["True", "False"], 1)).toBe(1);
});

it("does not leave a chart's third option alone on a second row", () => {
  render(
    <DataQuestion
      draft={null}
      onDraft={vi.fn()}
      payload={{ chart: CHART, options: ["Drug X", "Control", "Neither"] }}
    />,
  );
  const group = screen.getByTestId("quiz-v2-data-options");
  expect(group.className).toContain("grid-cols-3");
  expect(group.className).not.toContain("grid-cols-2");
});
