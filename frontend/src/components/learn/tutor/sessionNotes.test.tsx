// @vitest-environment jsdom
// The session's notes as tutor turns in the log (owner, 2026-12-05: never a box over it).
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopGoalProgress } from "@/lib/api";
import { goalNotice, goalPrereqLine, noteSpecsOf, useSessionNotes, type NoteHandlers, type NotesInput } from "./sessionNotes";

vi.mock("next/dynamic", () => ({ default: () => function Md({ children }: { children: React.ReactNode }) { return <div>{children}</div>; } }));
afterEach(cleanup);

const names = new Map([["n1", "Recursion"], ["n2", "Stacks"]]);
const base: NotesInput = {
  paused: null, topicOffer: null, practiceUnavailable: [], exhausted: false, goal: null, noCheckItems: null,
  crisisOnScreen: false, names, courseId: "c1", quizVisible: true,
};
const goal = (status: LoopGoalProgress["status"], prereqs: string[] = []) =>
  ({ status, remaining_target_node_ids: ["n2"], unresolved_prerequisite_ids: prereqs, attempted_node_ids: [] }) as unknown as LoopGoalProgress;

describe("noteSpecsOf", () => {
  it("practice out of questions: one short sentence, Check for new questions and the concept's quiz (no Course material)", () => {
    const [n] = noteSpecsOf({ ...base, practiceUnavailable: ["n1"] });
    expect(n.text).toBe("No new practice questions for Recursion right now.");
    expect(n.actions).toEqual(["refresh"]);
    expect(n.links?.map((l) => l.testId)).toEqual(["loop-practice-quiz-link"]);
  });

  it("names only the concepts it knows, never a stand-in", () => {
    expect(noteSpecsOf({ ...base, practiceUnavailable: ["n1", "gone"] })[0].text).toBe("No new practice questions for Recursion right now.");
    expect(noteSpecsOf({ ...base, practiceUnavailable: ["gone"] })[0].text).toBe("No new practice questions right now.");
  });

  it("practice already used up by the goal: no refresh, a new session brings more", () => {
    const [n] = noteSpecsOf({ ...base, practiceUnavailable: ["n1"], exhausted: true });
    expect(n.actions).toEqual([]);
    expect(n.text).toContain("a new session can practice them");
  });

  it("the goal: a sentence each, prerequisites named; no remaining-concepts list", () => {
    expect(noteSpecsOf({ ...base, goal: goal("needs_more_practice", ["n2"]) })[0].text).toBe("Your goal needs practice on Stacks first.");
    expect(noteSpecsOf({ ...base, goal: goal("needs_more_practice", ["n1", "gone", "n2"]) })[0].text)
      .toBe("Your goal needs practice on Recursion and Stacks first.");
    // prerequisites the session cannot name: nothing is said ("prerequisite practice" tells the student nothing)
    expect(noteSpecsOf({ ...base, goal: goal("needs_more_practice", ["gone"]) })).toEqual([]);
    expect(noteSpecsOf({ ...base, goal: goal("needs_more_practice") })).toEqual([]);
    const done = noteSpecsOf({ ...base, goal: goal("session_plan_finished" as LoopGoalProgress["status"]) })[0].text;
    expect(done).toContain("isn’t mastery yet");
    expect(done).not.toMatch(/left in your goal/);
  });

  it("the preparing note waits while a crisis card is the latest thing on screen", () => {
    expect(noteSpecsOf({ ...base, noCheckItems: "preparing", crisisOnScreen: true })).toEqual([]);
    expect(noteSpecsOf({ ...base, noCheckItems: "preparing" }).map((n) => n.testId)).toEqual(["loop-preparing-items"]);
  });

  it("goalPrereqLine: the wrap-up's carried-over line, only with named prerequisites", () => {
    expect(goalPrereqLine(goal("needs_more_practice", ["n2"]), names)).toBe("Your goal needs practice on Stacks first.");
    expect(goalPrereqLine(goal("needs_more_practice", ["gone"]), names)).toBeNull();
    expect(goalPrereqLine(goal("continue_available", ["n2"]), names)).toBeNull();
    expect(goalPrereqLine(null, names)).toBeNull();
  });

  it("goalNotice: inside a plan session the next-step offer is not said", () => {
    expect(goalNotice(goal("continue_available"), "plan")).toBeNull();
    expect(goalNotice(goal("continue_available"), "session")).not.toBeNull();
  });
});

const handlers: NoteHandlers = { canRefresh: true, refreshDisabled: false, onRefresh: vi.fn(), topicDisabled: false, onTopic: vi.fn() };
const msg = (id: string, role: ChatMsg["role"] = "assistant"): ChatMsg => ({ id, role, content: id });

function Log({ sid, input, messages, wrappedUp = false }: { sid: string; input: NotesInput; messages: ChatMsg[]; wrappedUp?: boolean }) {
  const notes = useSessionNotes(sid, noteSpecsOf(input), messages, handlers, wrappedUp);
  return (
    <div>
      <div data-testid="head">{notes.first()}</div>
      {messages.map((m) => <div key={m.id} data-testid={`m-${m.id}`}>{m.content}{notes.after(m.id)}</div>)}
      <div data-testid="end">{notes.unanchored()}</div>
    </div>
  );
}

describe("useSessionNotes", () => {
  it("says a note once, under the message that was latest when it arose, and keeps it when it is over", () => {
    const { rerender } = render(<Log sid="s1" input={base} messages={[msg("a")]} />);
    rerender(<Log sid="s1" input={{ ...base, practiceUnavailable: ["n1"] }} messages={[msg("a")]} />);
    expect(screen.getByTestId("m-a")).toContainElement(screen.getByTestId("loop-practice-unavailable"));
    fireEvent.click(screen.getByTestId("loop-practice-refresh"));
    expect(handlers.onRefresh).toHaveBeenCalled();
    // later turns do not move it; once over, it stays as said, without its actions
    rerender(<Log sid="s1" input={base} messages={[msg("a"), msg("b", "user"), msg("c")]} />);
    expect(screen.getByTestId("m-a")).toContainElement(screen.getByTestId("loop-practice-unavailable"));
    expect(screen.getAllByTestId("loop-practice-unavailable")).toHaveLength(1);
    expect(screen.queryByTestId("loop-practice-refresh")).toBeNull();
  });

  it("a note said before any message heads the log; a new session starts with none", () => {
    const { rerender } = render(<Log sid="s1" input={{ ...base, noCheckItems: "none" }} messages={[]} />);
    rerender(<Log sid="s1" input={{ ...base, noCheckItems: "none" }} messages={[msg("a")]} />);
    expect(screen.getByTestId("head")).toContainElement(screen.getByTestId("loop-no-check-items"));
    rerender(<Log sid="s2" input={base} messages={[]} />);
    expect(screen.queryByTestId("loop-no-check-items")).toBeNull();
  });

  it("once the session is wrapped up, none is drawn: the notes were about the lesson as it ran", () => {
    const input = { ...base, practiceUnavailable: ["n1"], noCheckItems: "none" as const };
    const { rerender } = render(<Log sid="s1" input={input} messages={[msg("a")]} />);
    rerender(<Log sid="s1" input={input} messages={[msg("a")]} />);
    expect(screen.getByTestId("loop-practice-unavailable")).toBeTruthy();
    rerender(<Log sid="s1" input={input} messages={[msg("a")]} wrappedUp />);
    expect(screen.queryByTestId("tutor-note")).toBeNull();
  });
});
