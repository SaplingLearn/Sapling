// @vitest-environment jsdom
/**
 * The Tutor's activity trail (docs/design/tutor-activity-trail.md): quiet rows
 * above a tutor turn's text. Collapsed by default; a row with something under
 * it opens in place; "No results" has no chevron and opens nothing; a
 * document or an artifact under a row opens beside the chat; the live
 * "Thinking…" row while the tutor works; a reply keeps its rows after a
 * reload (toChat carries them).
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ActivityTrail } from "./ActivityTrail";
import { ChatPanel } from "./ChatPanel";
import { toChat } from "@/lib/learn/messages";
import type { TutorActivityRow } from "@/lib/tutorActivity";

vi.mock("../Icon", () => ({ Icon: () => null }));
const flagged = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: flagged.flags, ready: true }) }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MarkdownStub({ children }: { children: React.ReactNode }) {
      return <div>{children}</div>;
    },
}));

afterEach(() => { cleanup(); flagged.flags = {}; });

const PASSAGES: TutorActivityRow = {
  id: "passages", kind: "passages", status: "done", label: "Read your course files", count: 3, detail: "3 passages",
  items: [
    { kind: "material", id: "doc-1", name: "Lecture 3.pdf", detail: "2 passages" },
    { kind: "source", name: "Class material", detail: "1 passage" },
  ],
};
const MASTERY: TutorActivityRow = {
  id: "tool-g1", kind: "mastery", status: "done", label: "Checked what you've mastered", count: 0, detail: "No results", items: [],
};
const MADE: TutorActivityRow = {
  id: "artifact", kind: "artifact", status: "done", label: "Made a cheat sheet", count: null, detail: null,
  items: [{ kind: "artifact", id: "art-1", artifact_kind: "sheet", name: "Recursion" }],
};
const THOUGHT: TutorActivityRow = {
  id: "thinking-1", kind: "thinking", status: "done", label: "Thought for 4s", count: null, detail: null, items: [],
  text: "Start from the base case.",
};

describe("ActivityTrail", () => {
  it("draws each row collapsed: icon, label and its muted count", () => {
    render(<ActivityTrail rows={[PASSAGES, MASTERY]} />);
    const row = screen.getByTestId("tutor-activity-row-passages");
    expect(row.textContent).toBe("Read your course files· 3 passages");
    const toggle = row.querySelector("button")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("tutor-activity-details-passages")).toBeNull();
  });

  it("opens a row in place to list its documents; only the student's own opens beside the chat", () => {
    const onOpen = vi.fn();
    render(<ActivityTrail rows={[PASSAGES]} onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId("tutor-activity-row-passages").querySelector("button")!);
    const details = screen.getByTestId("tutor-activity-details-passages");
    expect(details.textContent).toContain("Lecture 3.pdf· 2 passages");
    expect(details.textContent).toContain("Class material· 1 passage");
    expect(details.querySelectorAll("button")).toHaveLength(1); // class material is never opened
    fireEvent.click(screen.getByTestId("tutor-activity-item-doc-1"));
    expect(onOpen).toHaveBeenCalledWith(PASSAGES.items[0]);
  });

  it("reads 'No results' with no chevron and nothing to open", () => {
    render(<ActivityTrail rows={[MASTERY]} />);
    const row = screen.getByTestId("tutor-activity-row-tool-g1");
    expect(row.textContent).toBe("Checked what you've mastered· No results");
    expect(row.querySelector("button")).toBeNull();
  });

  it("opens the artifact a turn made", () => {
    const onOpen = vi.fn();
    render(<ActivityTrail rows={[MADE]} onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId("tutor-activity-row-artifact").querySelector("button")!);
    fireEvent.click(screen.getByTestId("tutor-activity-item-art-1"));
    expect(onOpen).toHaveBeenCalledWith(MADE.items[0]);
  });

  it("keeps the line, but opens nothing, while its section is hidden (the files under hide_library, a guide under hide_study)", () => {
    flagged.flags = { hide_library: "on", hide_study: "on" };
    const guide: TutorActivityRow = { ...MADE, id: "guide", items: [{ kind: "artifact", id: "art-2", artifact_kind: "guide", name: "Study guide" }] };
    render(<ActivityTrail rows={[PASSAGES, MADE, guide]} onOpen={vi.fn()} />);
    for (const id of ["passages", "artifact", "guide"]) fireEvent.click(screen.getByTestId(`tutor-activity-row-${id}`).querySelector("button")!);
    expect(screen.getByTestId("tutor-activity-details-passages").textContent).toContain("Lecture 3.pdf· 2 passages");
    expect(screen.queryByTestId("tutor-activity-item-doc-1")).toBeNull();
    expect(screen.queryByTestId("tutor-activity-item-art-2")).toBeNull();
    expect(screen.getByTestId("tutor-activity-item-art-1")).toBeTruthy(); // a cheat sheet is the Tutor's own
  });

  it("expands a thought to its reasoning, and a thought with none shows only its time", () => {
    render(<ActivityTrail rows={[THOUGHT, { ...THOUGHT, id: "thinking-2", text: "" }]} />);
    fireEvent.click(screen.getByTestId("tutor-activity-row-thinking-1").querySelector("button")!);
    expect(screen.getByTestId("tutor-activity-details-thinking-1").textContent).toBe("Start from the base case.");
    expect(screen.getByTestId("tutor-activity-row-thinking-2").querySelector("button")).toBeNull();
  });

  it("marks a running row and offers nothing to open until it is done", () => {
    render(<ActivityTrail rows={[{ ...PASSAGES, status: "running", label: "Searching your course files", detail: null }]} />);
    const row = screen.getByTestId("tutor-activity-row-passages");
    expect(row.getAttribute("data-status")).toBe("running");
    expect(row.querySelector("button")).toBeNull();
  });

  it("lists the concepts a row looked at with their mastery; a concept is never opened", () => {
    const concepts: TutorActivityRow = { id: "mastery", kind: "mastery", status: "done", label: "Checked what you've mastered",
      count: 2, detail: "2 concepts", items: [{ kind: "concept", name: "Recursion", detail: "Developing" }, { kind: "concept", name: "Stacks", detail: "Not started" }] };
    render(<ActivityTrail rows={[concepts]} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByTestId("tutor-activity-row-mastery").querySelector("button")!);
    const details = screen.getByTestId("tutor-activity-details-mastery");
    expect(details.textContent).toBe("Recursion· DevelopingStacks· Not started");
    expect(details.querySelectorAll("button")).toHaveLength(0);
  });

  it("still shows a trail stored before the level words, with its percent", () => {
    const stored: TutorActivityRow = { id: "mastery", kind: "mastery", status: "done", label: "Checked what you've mastered",
      count: 1, detail: "1 concept", items: [{ kind: "concept", name: "Recursion", detail: "42%" }] };
    render(<ActivityTrail rows={[stored]} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByTestId("tutor-activity-row-mastery").querySelector("button")!);
    expect(screen.getByTestId("tutor-activity-details-mastery").textContent).toBe("Recursion· 42%");
  });

  it("draws a row with no count with its own detail: the plan's concept", () => {
    render(<ActivityTrail rows={[{ id: "plan", kind: "plan", status: "done", label: "Checked today's plan", count: null, detail: "Recursion", items: [] }]} />);
    expect(screen.getByTestId("tutor-activity-row-plan").textContent).toBe("Checked today's plan· Recursion");
  });

  it("draws nothing for a turn that did nothing", () => {
    render(<ActivityTrail rows={[]} />);
    expect(screen.queryByTestId("tutor-activity")).toBeNull();
  });
});

describe("the trail in the conversation", () => {
  it("shows the live Thinking row until a word arrives, the rows above it as they come", () => {
    const { rerender } = render(<ChatPanel messages={[]} onSend={() => {}} streamingText="" />);
    expect(screen.getByTestId("tutor-thinking").textContent).toBe("Thinking…");
    const running = { ...MASTERY, status: "running" as const, label: "Checking what you've mastered", detail: null };
    rerender(<ChatPanel messages={[]} onSend={() => {}} streamingText="" streamingActivity={[running]} />);
    expect(screen.queryByTestId("tutor-thinking")).toBeNull(); // the running row carries the mark
    rerender(<ChatPanel messages={[]} onSend={() => {}} streamingText="" streamingActivity={[MASTERY]} />);
    expect(screen.getByTestId("tutor-thinking")).toBeTruthy();
    rerender(<ChatPanel messages={[]} onSend={() => {}} streamingText="A base case" streamingActivity={[MASTERY]} />);
    expect(screen.queryByTestId("tutor-thinking")).toBeNull();
    const turn = screen.getByTestId("tutor-turn");
    // above the text (the tutor's mark stands beside the turn, out of its flow)
    expect(turn.querySelector(":scope > :not([data-testid=tutor-mark])")?.getAttribute("data-testid")).toBe("tutor-activity");
    expect(turn.textContent).toContain("A base case");
  });

  it("keeps a reply's trail after a reload: the messages read carries it", () => {
    const messages = toChat([
      { id: "u1", role: "user", content: "why?" },
      { id: "a1", role: "assistant", content: "Because.", activity: [PASSAGES, THOUGHT] },
      { id: "a2", role: "assistant", content: "Plain." },
    ]);
    expect(messages[2].activity).toBeUndefined();
    const onOpen = vi.fn();
    render(<ChatPanel messages={messages} onSend={() => {}} onOpenActivity={onOpen} />);
    expect(screen.getAllByTestId("tutor-activity")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("tutor-activity-row-passages").querySelector("button")!);
    fireEvent.click(screen.getByTestId("tutor-activity-item-doc-1"));
    expect(onOpen).toHaveBeenCalledWith(PASSAGES.items[0]);
  });

  it("a running thought shows its latest line beside the label, muted", () => {
    const live: TutorActivityRow = { id: "thinking-1", kind: "thinking", status: "running", label: "Thinking…",
      count: null, detail: null, items: [], latest: "Start from the base case." };
    render(<ChatPanel messages={[]} onSend={() => {}} streamingText="" streamingActivity={[live]} />);
    const row = screen.getByTestId("tutor-activity-row-thinking-1");
    expect(row.textContent).toBe("Thinking…Start from the base case.");
    expect(screen.getByTestId("tutor-activity-latest").className).toContain("truncate");
    expect(screen.queryByTestId("tutor-thinking")).toBeNull(); // the running row is the live mark
  });
});
