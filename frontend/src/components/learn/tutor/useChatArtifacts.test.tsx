// @vitest-environment jsdom
/**
 * A chat's artifacts in its conversation (docs/design/tutor-artifacts-in-chat.md):
 * "Making a cheat sheet…" while it is made, the "Open beside" card under the
 * reply once it is, chips for a "which one?" ask, nothing for a failure, and
 * the cards placed again after a reload by the messages' times.
 */
import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/flashcards/review/Review", () => ({
  Review: ({ deck }: { deck: { id: string }[] }) => <div data-testid="real-review" data-deck={deck.map((c) => c.id).join(",")} />,
}));
const quizApi = vi.hoisted(() => ({
  fetchQuizConfig: vi.fn(() => new Promise(() => {})), generateQuiz: vi.fn(() => new Promise(() => {})), answerQuestion: vi.fn(), submitQuiz: vi.fn(),
  getAttempt: vi.fn(), listAttempts: vi.fn(),
}));
vi.mock("@/lib/quiz/api", () => quizApi);

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopTurnArtifact } from "@/lib/api";
import { courseArtifactsOf } from "../chat/artifacts/useCourseArtifacts";
import { DECK_CARDS, MADE_ROWS, NODE, SESSION, TOPIC } from "../chat/artifacts/__fixtures__/chatMade";
import { article, makingCopy, pickText, placeRows } from "./chatArtifacts";
import { useChatArtifacts, type ChatArtifactsViewInput } from "./useChatArtifacts";

afterEach(cleanup);

const SHEET = MADE_ROWS[0];
const msg = (id: string, role: "user" | "assistant", content = id): ChatMsg => ({ id, role, content });
const made = (row = SHEET): LoopTurnArtifact => ({ status: "made", kind: row.kind, label: "Cheat sheet", id: row.id, title: row.title, topic: row.topic, concept: null, row });

function setup() {
  const hook = renderHook(() => useChatArtifacts());
  const onOpen = vi.fn(), onPick = vi.fn();
  const view = (over: Partial<ChatArtifactsViewInput> & { messages: ChatMsg[] }) => {
    const rows = over.rows ?? hook.result.current.rows;
    return hook.result.current.view({
      sessionId: SESSION, rows, artifacts: courseArtifactsOf({ made: [...rows] }, null),
      openId: null, onOpen, onPick, streaming: false, inChat: { userId: "u1", answerable: true, back: "/learn" }, ...over,
    });
  };
  // a render of the log's pieces; `done` unmounts it alone (cleanup() would unmount the hook too)
  let shown: ReturnType<typeof render> | null = null;
  const show = (node: React.ReactNode) => { shown = render(<>{node}</>); return shown; };
  const done = () => { shown?.unmount(); shown = null; };
  return { hook, view, show, done, onOpen, onPick };
}

describe("the copy", () => {
  it("names what is made, and what a chip sends", () => {
    expect(makingCopy("Cheat sheet")).toBe("Making a cheat sheet…");
    expect(makingCopy("Worked example")).toBe("Making a worked example…");
    expect(makingCopy("Flashcards")).toBe("Making flashcards…");
    expect(article("Example")).toBe("an ");
    expect(pickText("Cheat sheet", "Gradient Descent")).toBe("Make me a cheat sheet on Gradient Descent");
    expect(pickText("Flashcards", "")).toBe("Make me flashcards");
  });
});

describe("a streamed turn", () => {
  it("shows Making… under the student's message, then the card at the log's end, then under the reply", () => {
    const { hook, view, show, done } = setup();
    let h!: ReturnType<typeof hook.result.current.turn.handlers>;
    act(() => { h = hook.result.current.turn.handlers(() => true); });
    act(() => h.onArtifactMaking?.({ kind: "sheet", label: "Cheat sheet" }));
    const asked = [msg("a0", "assistant"), msg("u1", "user", "Make me a cheat sheet on Gradient Descent")];
    show(view({ messages: asked, streaming: true }).after(asked[1]));
    const making = screen.getByTestId("artifact-making");
    expect(making.dataset.kind).toBe("sheet");
    expect(making.textContent).toContain("Making a cheat sheet…");
    done();
    // only under the latest student message, and only while the turn runs
    expect(view({ messages: asked, streaming: true }).after(asked[0])).toBeNull();
    expect(view({ messages: asked, streaming: false }).after(asked[1])).toBeNull();

    // made: no placeholder; the card follows the reply as it streams in, and the pane lists it
    act(() => h.onArtifact?.(made()));
    expect(hook.result.current.rows.map((r) => r.id)).toEqual([SHEET.id]);
    expect(view({ messages: asked, streaming: true }).after(asked[1])).toBeNull();
    show(view({ messages: asked, streaming: true }).tail());
    expect(screen.getByTestId(`artifact-card-made:${SHEET.id}`).textContent).toContain("Open beside");
    done();

    // done: under the reply
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served(made()); });
    expect(extra.id).toMatch(/^assistant-artifact-/);
    const replied = [...asked, msg(extra.id!, "assistant")];
    const v = view({ messages: replied });
    expect(v.tail()).toBeNull();
    expect(v.loose.some((a) => a.id === `made:${SHEET.id}`)).toBe(false);
    show(v.after(replied[2]));
    fireEvent.click(screen.getByTestId(`artifact-card-made:${SHEET.id}`));
  });

  it("opens the pane on the card's artifact", () => {
    const { hook, view, show, onOpen } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served(made()); });
    const log = [msg("u1", "user"), msg(extra.id!, "assistant")];
    show(view({ messages: log }).after(log[1]));
    fireEvent.click(screen.getByTestId(`artifact-card-made:${SHEET.id}`));
    expect(onOpen).toHaveBeenCalledWith(`made:${SHEET.id}`);
  });

  it("drops Making… when the turn fails, and the row made before the failure is loose (the chat's end)", () => {
    const { hook, view } = setup();
    let h!: ReturnType<typeof hook.result.current.turn.handlers>;
    act(() => { h = hook.result.current.turn.handlers(() => true); });
    act(() => h.onArtifactMaking?.({ kind: "sheet", label: "Cheat sheet" }));
    act(() => h.onArtifact?.(made()));
    const log = [msg("u1", "user")];
    const v = view({ messages: log });
    expect(v.after(log[0])).toBeNull();
    expect(v.tail()).toBeNull();
    expect(v.loose.map((a) => a.id)).toEqual([`made:${SHEET.id}`]);
    // the next turn starts clean
    act(() => { h = hook.result.current.turn.handlers(() => true); });
    expect(view({ messages: log, streaming: true }).after(log[0])).toBeNull();
  });

  it("ignores the events of a turn it no longer owns", () => {
    const { hook } = setup();
    let h!: ReturnType<typeof hook.result.current.turn.handlers>;
    act(() => { h = hook.result.current.turn.handlers(() => false); });
    act(() => { h.onArtifactMaking?.({ kind: "sheet", label: "Cheat sheet" }); h.onArtifact?.(made()); });
    expect(hook.result.current.rows).toEqual([]);
  });
});

describe("a failure and an ask", () => {
  it("shows nothing for a failure: the reply says it", () => {
    const { hook } = setup();
    let extra: Partial<ChatMsg> = { id: "x" };
    act(() => { extra = hook.result.current.turn.served({ status: "failed", kind: "sheet", label: "Cheat sheet", reason: "limited", detail: "Too many." }); });
    expect(extra).toEqual({});
    expect(hook.result.current.rows).toEqual([]);
    act(() => { extra = hook.result.current.turn.served(undefined); });
    expect(extra).toEqual({});
  });

  it("a full shelf: 'Open artifacts' under its reply opens the list, where one is deleted", () => {
    const { hook, view, show, done } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served({ status: "failed", kind: "sheet", label: "Cheat sheet", reason: "full", detail: "Full." }); });
    expect(extra.id).toBeTruthy();
    const log = [msg("u1", "user"), msg(extra.id!, "assistant")];
    const onOpenList = vi.fn();
    show(view({ messages: log, onOpenList }).after(log[1]));
    fireEvent.click(screen.getByTestId("artifact-shelf-full"));
    expect(onOpenList).toHaveBeenCalled();
    done();
    // no pane to open (a phone), or the student has said something since: nothing
    expect(view({ messages: log }).after(log[1])).toBeNull();
    expect(view({ messages: [...log, msg("u2", "user")], onOpenList }).after(log[1])).toBeNull();
  });

  it("offers the choices as chips under the reply; a pick sends 'Make me a …' on the topic asked about", () => {
    const { hook, view, show, done, onPick } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => {
      extra = hook.result.current.turn.served({ status: "ask", topic: TOPIC, choices: [{ kind: "sheet", label: "Cheat sheet" }, { kind: "flashcards", label: "Flashcards" }, { kind: "example", label: "Worked example" }] });
    });
    const log = [msg("u1", "user", `Make me something on ${TOPIC}`), msg(extra.id!, "assistant", "Which one?")];
    show(view({ messages: log }).after(log[1]));
    expect(screen.getByTestId("artifact-ask-sheet").textContent).toBe("Cheat sheet");
    fireEvent.click(screen.getByTestId("artifact-ask-flashcards"));
    expect(onPick).toHaveBeenCalledWith(`Make me flashcards on ${TOPIC}`);
    done();
    // held while a turn runs; gone once the student has said something since
    show(view({ messages: log, streaming: true }).after(log[1]));
    expect((screen.getByTestId("artifact-ask-example") as HTMLButtonElement).disabled).toBe(true);
    done();
    expect(view({ messages: [...log, msg("u2", "user")] }).after(log[1])).toBeNull();
  });

  it("names the server's topic on a chip, not the student's raw words", () => {
    const { hook, view, show, onPick } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => {
      extra = hook.result.current.turn.served({ status: "ask", topic: "Two's Complement", choices: [{ kind: "sheet", label: "Cheat sheet" }] });
    });
    const log = [msg("u1", "user", "can you help me with that twos complement thing for the exam?"), msg(extra.id!, "assistant", "Which one?")];
    show(view({ messages: log }).after(log[1]));
    fireEvent.click(screen.getByTestId("artifact-ask-sheet"));
    expect(onPick).toHaveBeenCalledWith("Make me a cheat sheet on Two's Complement");
  });

  it("names no topic when the server found none", () => {
    const { hook, view, show, onPick } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served({ status: "ask", topic: "", choices: [{ kind: "sheet", label: "Cheat sheet" }] }); });
    const log = [msg("u1", "user", "make me something for the exam"), msg(extra.id!, "assistant", "Which one?")];
    show(view({ messages: log }).after(log[1]));
    fireEvent.click(screen.getByTestId("artifact-ask-sheet"));
    expect(onPick).toHaveBeenCalledWith("Make me a cheat sheet");
  });
});

describe("after a reload", () => {
  it("puts each of the session's rows under the first tutor message written at or after it", () => {
    const { hook, view, show, done } = setup();
    const read = [
      { id: "m1", role: "user", content: "cheat sheet please", created_at: "2026-12-05T10:00:30+00:00" },
      { id: "m2", role: "assistant", content: "Here it is", created_at: "2026-12-05T10:01:05+00:00" },
      { id: "m3", role: "user", content: "and the rest", created_at: "2026-12-05T10:05:00+00:00" },
      { id: "m4", role: "assistant", content: "Done", created_at: "2026-12-05T10:05:30+00:00" },
    ];
    let back: typeof read = [];
    act(() => { back = hook.result.current.turn.restore(read); });
    expect(back).toBe(read);
    const log = read.map((m) => msg(m.id, m.role as "user" | "assistant", m.content));
    const v = view({ messages: log, rows: MADE_ROWS });
    // the sheet (10:01) goes under m2; the rest (10:02–10:06) under m4; the last row, after every message, is loose
    show(v.after(log[1]));
    expect(screen.getAllByTestId(/^artifact-card-/).map((e) => e.dataset.testid)).toEqual(["artifact-card-made:row-sheet"]);
    done();
    show(v.after(log[3]));
    expect(screen.getAllByTestId(/^artifact-card-/).map((e) => e.dataset.testid)).toEqual([
      "artifact-card-made:row-example", "artifact-card-made:row-trace", "artifact-card-made:row-diagram", `artifact-card-cards:${TOPIC}`,
    ]);
    expect(v.loose.filter((a) => "sessionId" in a).map((a) => a.id)).toEqual(["made:row-practice"]);
    // another session's rows are not this chat's
    expect(view({ messages: log, rows: MADE_ROWS, sessionId: "other" }).after(log[1])).toBeNull();
  });

  it("places nothing without times or a session", () => {
    expect(placeRows({ rows: MADE_ROWS, sessionId: null, live: {}, times: {}, messages: [] }).ids.size).toBe(0);
    expect(placeRows({ rows: MADE_ROWS, sessionId: SESSION, live: {}, times: {}, messages: [msg("a", "assistant")] }).ids.size).toBe(0);
  });
});

describe("one renderer per kind (the registry's places)", () => {
  const DECK = MADE_ROWS.find((r) => r.kind === "flashcards")!;
  const PRACTICE = MADE_ROWS.find((r) => r.kind === "practice")!;

  it("takes a practice set made on this screen right under its reply: the quiz starts there", async () => {
    const { hook, view, show } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served(made(PRACTICE)); });
    const log = [msg("u1", "user", `Quiz me on ${TOPIC}`), msg(extra.id!, "assistant")];
    show(view({ messages: log }).after(log[1]));
    expect(screen.getByTestId("chat-practice").dataset.artifactId).toBe(PRACTICE.id);
    expect(screen.queryByTestId(`artifact-card-made:${PRACTICE.id}`)).toBeNull();
    expect(await screen.findByTestId("chat-quiz-writing")).toBeTruthy();
    expect(quizApi.generateQuiz).toHaveBeenCalledWith(expect.objectContaining({ conceptNodeId: NODE, explicitConcept: true }));
  });

  it("flips the deck's new cards in place, and opens the whole deck beside the chat", () => {
    const { hook, view, show, onOpen } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served(made(DECK)); });
    const log = [msg("u1", "user"), msg(extra.id!, "assistant")];
    const rows = hook.result.current.rows;
    show(view({ messages: log, artifacts: courseArtifactsOf({ made: [...rows], cards: [...DECK_CARDS, { ...DECK_CARDS[0], id: "older" }] }, null) }).after(log[1]));
    expect(screen.getByTestId("real-review").dataset.deck).toBe("fc1,fc2,fc3");
    expect(screen.queryByTestId(`artifact-card-cards:${TOPIC}`)).toBeNull();
    fireEvent.click(screen.getByTestId("chat-cards-all"));
    expect(onOpen).toHaveBeenCalledWith(`cards:${TOPIC}`);
  });

  it("shows a deck whose cards are not read as its card, and a lesson kind always as its card", () => {
    const { hook, view, show } = setup();
    let extra: Partial<ChatMsg> = {};
    act(() => { extra = hook.result.current.turn.served(made(DECK)); });
    const log = [msg("u1", "user"), msg(extra.id!, "assistant")];
    show(view({ messages: log }).after(log[1]));
    expect(screen.getByTestId(`artifact-card-cards:${TOPIC}`)).toBeTruthy();
    expect(screen.queryByTestId("chat-cards")).toBeNull();
  });
});
