// @vitest-environment jsdom
/**
 * The question-types dialog (`Quiz Setup.dc.html` `s-types`, `s-noexam`).
 *
 * Drawn from a catalog of all 26 types so the grouping, the count and the
 * previews are checked against the real shape, not a three-type stand-in.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2Config } from "@/lib/quizV2/types";

import { frameCount } from "../previews/HowToAnswer";
import { TypePicker, groupedTypes, offeredPresets, presetFor } from "./TypePicker";
import { timeLabel } from "./TypePreview";

const GROUPS: [string, string[]][] = [
  ["Recall", ["mc", "tf", "fill", "short"]],
  ["Exam-style", ["data", "passage", "design", "scenario", "why", "case"]],
  ["Concepts", ["explain", "connect", "compare", "flaw", "dialogue"]],
  ["Visual", ["label", "sequence", "sketch", "sort", "highlight", "position"]],
  ["Calculate and apply", ["calc", "steps", "manip", "predict", "build"]],
];

const CONFIG = {
  types: GROUPS.flatMap(([group, keys]) =>
    keys.map((key) => ({ key, name: `Name of ${key}`, group, recommended_ms: 45000 })),
  ),
  presets: [
    { key: "ai_next_exam", name: "Best for next exam", blurb: "", types: ["data", "case", "mc"] },
    { key: "exam_style", name: "Exam-style", blurb: "Common exam formats", types: ["passage", "mc"] },
    { key: "learn", name: "Learn it", blurb: "Hands-on, step by step", types: ["build", "fill"] },
    { key: "recall", name: "Quick recall", blurb: "Fast fact checks", types: ["mc", "tf"] },
    { key: "custom", name: "Custom mix", blurb: "", types: [] },
  ],
  lengths: [],
} as unknown as QuizV2Config;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function open(props: Partial<React.ComponentProps<typeof TypePicker>> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <TypePicker
      config={CONFIG}
      value={["mc", "tf"]}
      preset="recall"
      onApply={onApply}
      onClose={onClose}
      {...props}
    />,
  );
  return { onApply, onClose };
}

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("is a modal dialog named Question types", () => {
  open();
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(screen.getByRole("dialog", { name: "Question types" })).toBe(dialog);
});

it("lists every type the config has, by the config's groups", () => {
  open();
  expect(groupedTypes(CONFIG).map((g) => g.name)).toEqual(GROUPS.map(([g]) => g));
  expect(screen.getAllByRole("checkbox")).toHaveLength(26);
  const picker = screen.getByTestId("quiz-v2-type-picker");
  for (const [group] of GROUPS) expect(picker).toHaveTextContent(group);
});

it("draws a type the config gains without a code change", () => {
  const more = {
    ...CONFIG,
    types: [...CONFIG.types, { key: "zz", name: "A new type", group: "Recall", recommended_ms: 1000 }],
  } as unknown as QuizV2Config;
  open({ config: more });
  expect(screen.getByTestId("quiz-v2-type-zz")).toHaveTextContent("A new type");
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("out of 27 types chosen");
});

it("counts live, in the prototype's words", () => {
  open();
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("2 out of 26 types chosen");
  fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("3 out of 26 types chosen");
});

it("selects and deselects a type, and applies the set", () => {
  const { onApply } = open();
  fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
  expect(screen.getByTestId("quiz-v2-type-short")).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByTestId("quiz-v2-type-mc"));
  expect(screen.getByTestId("quiz-v2-type-mc")).toHaveAttribute("aria-checked", "false");
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onApply).toHaveBeenCalledWith({ types: ["tf", "short"], preset: "custom" });
});

it("resets the types to the preset's list when a preset is chosen", () => {
  const { onApply } = open();
  fireEvent.click(screen.getByTestId("quiz-v2-type-short"));
  fireEvent.click(screen.getByTestId("quiz-v2-preset-learn"));
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("2 out of 26");
  expect(screen.getByTestId("quiz-v2-type-short")).toHaveAttribute("aria-checked", "false");
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onApply).toHaveBeenCalledWith({ types: ["build", "fill"], preset: "learn" });
});

it("Cancel and Close apply nothing, and Use these types is off at zero", () => {
  const { onApply, onClose } = open();
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-cancel"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-close"));
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onApply).not.toHaveBeenCalled();
  cleanup();
  open({ value: [], preset: "custom" });
  expect(screen.getByTestId("quiz-v2-type-picker-apply")).toBeDisabled();
});

it("closes on Escape", () => {
  const { onClose, onApply } = open();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
  expect(onApply).not.toHaveBeenCalled();
});

it("keeps Tab inside the dialog", () => {
  open();
  const buttons = within(screen.getByTestId("quiz-v2-type-picker"))
    .getAllByRole("button")
    .filter((b) => b.tabIndex >= 0);
  const last = buttons[buttons.length - 1];
  last.focus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(document.activeElement).not.toBe(last);
  expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
});

it("walks the presets with the arrow keys, choosing as it goes", () => {
  open({ value: ["data", "case", "mc"], preset: "ai_next_exam" });
  const first = screen.getByTestId("quiz-v2-preset-ai_next_exam");
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowRight" });
  // Exam-style is not offered with an exam on the calendar, so Learn it is next.
  expect(screen.getByTestId("quiz-v2-preset-learn")).toHaveAttribute("aria-checked", "true");
  expect(document.activeElement).toBe(screen.getByTestId("quiz-v2-preset-learn"));
  fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
  expect(screen.getByTestId("quiz-v2-preset-ai_next_exam")).toHaveAttribute("aria-checked", "true");
});

it("keeps one preset in the tab order", () => {
  open();
  const radios = screen.getAllByRole("radio");
  expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
});

// ── s-types / s-noexam ──────────────────────────────────────────────────────

it("offers 'Best for next exam' in the first slot when an exam is on the calendar", () => {
  open();
  const names = screen.getAllByRole("radio").map((r) => r.textContent);
  expect(names[0]).toContain("Best for next exam");
  expect(screen.queryByTestId("quiz-v2-preset-exam_style")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-preset-custom")).toBeNull();
});

it("offers 'Exam-style' with its blurb, and not the exam preset, when there is no exam (s-noexam)", () => {
  open({ hasExam: false, value: ["passage", "mc"], preset: "exam_style" });
  const first = screen.getAllByRole("radio")[0];
  expect(first).toHaveTextContent("Exam-style");
  expect(first).toHaveTextContent("Common exam formats");
  expect(first).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByTestId("quiz-v2-preset-ai_next_exam")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-type-picker-why")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-type-exampick-data")).toBeNull();
});

it("only names a preset the picker offers", () => {
  const offered = offeredPresets(CONFIG.presets, false);
  expect(offered.map((p) => p.key)).toEqual(["exam_style", "learn", "recall"]);
  expect(presetFor(offered, ["data", "case", "mc"])).toBe("custom");
  expect(presetFor(offered, ["tf", "mc"])).toBe("recall");
});

it("badges the exam preset's types 'Exam pick'", () => {
  open({ value: ["data", "case", "mc"], preset: "ai_next_exam" });
  expect(screen.getByTestId("quiz-v2-type-exampick-data")).toHaveTextContent("Exam pick");
  expect(screen.queryByTestId("quiz-v2-type-exampick-tf")).toBeNull();
});

it("draws 'Why these types for <exam>' only from what it is given", () => {
  open({ value: ["data", "case", "mc"], preset: "ai_next_exam" });
  expect(screen.queryByTestId("quiz-v2-type-picker-why")).toBeNull();
  cleanup();
  open({
    value: ["data", "case", "mc"],
    preset: "ai_next_exam",
    examPlan: { exam: "Midterm 2", reasons: ["One reason.", "Another."], sources: ["Syllabus", "Midterm 1"] },
  });
  const why = screen.getByTestId("quiz-v2-type-picker-why");
  expect(why).toHaveTextContent("Why these types for Midterm 2");
  expect(why).toHaveTextContent("One reason.");
  expect(why).toHaveTextContent("Based on");
  expect(why).toHaveTextContent("Midterm 1");
});

it("shows the loading card, with its status line, instead of the reasons", () => {
  open({
    value: ["data", "case", "mc"],
    preset: "ai_next_exam",
    examPlanLoading: "Reading Lectures 6 and 7…",
    examPlan: { exam: "Midterm 2", reasons: ["x"], sources: [] },
  });
  expect(screen.getByTestId("quiz-v2-type-picker-loading")).toHaveTextContent(
    "Reading Lectures 6 and 7…",
  );
  expect(screen.queryByTestId("quiz-v2-type-picker-why")).toBeNull();
});

// ── the animated preview ────────────────────────────────────────────────────

it("opens a type's preview after a beat of hover, and closes it on leave", () => {
  vi.useFakeTimers();
  open();
  const tile = screen.getByTestId("quiz-v2-type-mc");
  fireEvent.mouseEnter(tile);
  tick(300);
  expect(screen.queryByTestId("quiz-v2-type-preview-card")).toBeNull();
  tick(200);
  const card = screen.getByTestId("quiz-v2-type-preview-card");
  expect(card).toHaveTextContent("Name of mc");
  expect(card).toHaveTextContent("Pick one answer");
  expect(screen.getByTestId("quiz-v2-type-preview-time")).toHaveTextContent("About 45 sec");
  fireEvent.mouseLeave(tile);
  expect(screen.queryByTestId("quiz-v2-type-preview-card")).toBeNull();
});

it("opens it for keyboard focus too, and describes the tile by it", () => {
  vi.useFakeTimers();
  open();
  const tile = screen.getByTestId("quiz-v2-type-sketch");
  act(() => tile.focus());
  tick(450);
  expect(screen.getByTestId("quiz-v2-type-preview-card")).toHaveTextContent("Name of sketch");
  expect(tile.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
  fireEvent.blur(tile);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("shows the answered frame when motion is reduced", () => {
  vi.useFakeTimers();
  open();
  fireEvent.mouseEnter(screen.getByTestId("quiz-v2-type-mc"));
  tick(450);
  expect(screen.getByTestId("quiz-v2-preview-scene").dataset.frame).toBe(
    String(frameCount("pick-one") - 1),
  );
});

it("has a preview for every type in the catalog", () => {
  vi.useFakeTimers();
  open();
  for (const type of CONFIG.types) {
    const tile = screen.getByTestId(`quiz-v2-type-${type.key}`);
    fireEvent.mouseEnter(tile);
    tick(450);
    expect(screen.getByTestId("quiz-v2-type-preview-card")).toBeInTheDocument();
    fireEvent.mouseLeave(tile);
  }
});

it("says a type's time in seconds or minutes", () => {
  expect(timeLabel(45000)).toBe("About 45 sec");
  expect(timeLabel(150000)).toBe("About 2.5 min");
});
