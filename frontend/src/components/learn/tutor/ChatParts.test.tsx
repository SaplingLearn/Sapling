// @vitest-environment jsdom
/** A chat's own pieces (board 11): the ⋯ menu, its log's end, the answer box. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatMenu, ChatTail, CountsToward, answerBoxOf } from "./ChatParts";
import type { Artifact } from "../chat/artifacts/model";

afterEach(cleanup);

describe("ChatMenu", () => {
  it("Rename saves the new name; Delete asks once more", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn(), onDelete = vi.fn();
    render(<ChatMenu title="Stacks question" onRename={onRename} onDelete={onDelete} />);
    await user.click(screen.getByTestId("tutor-chat-menu"));
    await user.click(screen.getByTestId("tutor-chat-rename"));
    const field = await screen.findByTestId("tutor-chat-name");
    await user.clear(field);
    await user.type(field, "Stacks vs queues");
    await user.click(screen.getByTestId("tutor-chat-rename-save"));
    expect(onRename).toHaveBeenCalledWith("Stacks vs queues");
    await user.click(screen.getByTestId("tutor-chat-menu"));
    await user.click(screen.getByTestId("tutor-chat-delete"));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(await screen.findByTestId("tutor-chat-delete-confirm"));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe("ChatTail", () => {
  const example: Artifact = { kind: "example", id: "example:Stacks", title: "Push and pop", sessionId: "s1", problem: "Push 1, 2; pop.", steps: [] };
  const other: Artifact = { ...example, id: "example:Queues", title: "Enqueue", sessionId: "s0" };

  it("lists the chat's own artifacts as cards that open beside it, and the plan line when there is one", async () => {
    const onOpen = vi.fn(), onPractice = vi.fn();
    render(<ChatTail artifacts={[example, other]} sessionId="s1" openId={null} onOpen={onOpen}
      concept="Stacks" onPractice={onPractice} practiceDisabled={false} />);
    const card = screen.getByTestId("artifact-card-example:Stacks");
    expect(card).toHaveTextContent("Open beside");
    expect(screen.queryByTestId("artifact-card-example:Queues")).toBeNull(); // another session's
    await userEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith("example:Stacks");
    expect(screen.getByTestId("tutor-chat-plan-line")).toHaveTextContent("Stacks is on today’s plan.");
    await userEvent.click(screen.getByTestId("tutor-chat-practice"));
    expect(onPractice).toHaveBeenCalledTimes(1);
  });

  it("no concept on today's plan: no line", () => {
    render(<ChatTail artifacts={[]} sessionId="s1" openId={null} onOpen={vi.fn()} concept={null} onPractice={vi.fn()} practiceDisabled={false} />);
    expect(screen.queryByTestId("tutor-chat-plan-line")).toBeNull();
  });
});

describe("CountsToward", () => {
  it("says what a graded quick check moved, as a plain line", () => {
    render(<CountsToward concept="Linked lists" />);
    const line = screen.getByTestId("tutor-quick-check-counts");
    expect(line).toHaveTextContent("Counts toward Linked lists. A chat check moves your skill like any other.");
    expect(line.querySelector("b, svg")).toBeNull();
  });
});

describe("answerBoxOf", () => {
  const written = { question_hash: "q", format: "free", difficulty: 1, prompt: "Why?", options: null } as never;
  const mc = { ...(written as object), format: "mc_reason" } as never;
  const opts = { hint: "Hint", skip: { disabled: false, onSkip: vi.fn() } };

  it("a plan session's written check is graded; a chat's is a quick one with Skip", () => {
    expect(answerBoxOf("plan", written, opts)).toMatchObject({ graded: true, label: "Your answer", hint: "Hint" });
    expect(answerBoxOf("plan", written, opts)?.skip).toBeUndefined();
    const quick = answerBoxOf("chat", written, opts);
    expect(quick).toMatchObject({ graded: false, label: "Your answer", hint: "Hint" });
    expect(quick?.skip).toBeTruthy();
  });

  it("none for a plan-less session, a multiple-choice check, or no check", () => {
    expect(answerBoxOf("session", written, opts)).toBeUndefined();
    expect(answerBoxOf("chat", mc, opts)).toBeUndefined();
    expect(answerBoxOf("plan", null, opts)).toBeUndefined();
  });
});
