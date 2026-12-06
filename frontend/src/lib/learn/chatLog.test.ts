import { describe, expect, it } from "vitest";

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopCheckItem, LoopPanelConcept, LoopPrequestion } from "@/lib/api";
import { PROBE_PHASE_OPENERS } from "@/components/learn/loopHistory";
import { examGreeting } from "@/components/learn/tutor/inChat/chatQuizModel";
import { cardRows, crisisOnScreen, hideCardRows, logHistory } from "./chatLog";
import type { ExamOnScreen } from "./useLoopProbe";

const msg = (role: "user" | "assistant", content: string): ChatMsg => ({ id: content, role, content });
const item = (prompt: string) =>
  ({ question_hash: "qh", prompt, format: "free", difficulty: 2 }) as LoopCheckItem;

describe("the rows the log starts from", () => {
  const opener = msg("assistant", PROBE_PHASE_OPENERS[0]);
  const said = msg("user", "ok");
  const names = new Map([["n1", "Linked lists"], ["n2", "Hash maps"]]);
  const exam: ExamOnScreen = { sid: "s1", concept_ids: ["n1", "n2"], questions: 4 };
  const approved = { concepts: [{ node_id: "n1", concept_name: "Linked lists" }] as LoopPanelConcept[] };

  it("leaves the check-in's greeting as the tutor said it", () => {
    expect(logHistory([opener, said], "probe", null, names, null, null)).toEqual([opener, said]);
  });

  it("reads the opener as the practice exam's own greeting when one stands in for the check-in", () => {
    const shown = logHistory([opener, said], "probe", exam, names, null, null);
    expect(shown[0].content).toBe(examGreeting(exam.concept_ids, names, exam.questions));
    expect(shown[0].content).toContain("Linked lists and Hash maps");
    expect(shown[1]).toBe(said);
  });

  it("shows the approved plan on the opener's row past the check-in (U2)", () => {
    const shown = logHistory([opener, said], "teach", null, names, null, approved);
    expect(shown[0].content).not.toBe(PROBE_PHASE_OPENERS[0]);
    expect(shown[0].content).toContain("Linked lists");
  });

  it("ignores an exam outside the check-in — the plan's row wins", () => {
    expect(logHistory([opener, said], "teach", exam, names, null, approved))
      .toEqual(logHistory([opener, said], "teach", null, names, null, approved));
  });

  it("leaves a log whose first row is not the opener alone", () => {
    const own = [msg("assistant", "Something else"), said];
    expect(logHistory(own, "probe", exam, names, null, null)).toBe(own);
  });
});

describe("the rows a card is already showing", () => {
  it("collects the pose, the hint and the guess's pose", () => {
    const rows = cardRows(item("Pose?"), { reply: "Hint text" }, { question_hash: "pq", text: "Guess?" } as LoopPrequestion, "");
    expect([...rows].sort()).toEqual(["Guess?", "Hint text", "Pose?"]);
  });

  it("collects every rung of the open check's hint ladder", () => {
    const rows = cardRows(item("Pose?"), null, null, "Rung one\u0000Rung two");
    expect([...rows].sort()).toEqual(["Pose?", "Rung one", "Rung two"]);
  });

  it("leaves a denied hint, and a hint with no item, out", () => {
    expect([...cardRows(item("Pose?"), { denied: "no_genuine_attempt" }, null, "")]).toEqual(["Pose?"]);
    expect([...cardRows(null, { reply: "Hint text" }, null, "")]).toEqual([]);
  });

  it("is empty with nothing on a card", () => {
    expect(cardRows(null, null, null, "").size).toBe(0);
  });

  it("adds to the set the caller already has (the answered checks')", () => {
    const into = new Set(["Earlier pose"]);
    expect(cardRows(item("Pose?"), null, null, "", into)).toBe(into);
    expect([...into].sort()).toEqual(["Earlier pose", "Pose?"]);
  });
});

describe("hiding those rows in the log", () => {
  const history = [msg("assistant", "Pose?"), msg("user", "Pose?"), msg("assistant", "Something else")];

  it("marks only the assistant rows a card shows", () => {
    const shown = hideCardRows(history, new Set(), new Set(["Pose?"]));
    expect(shown.map((m) => m.visuallyHidden)).toEqual([true, undefined, undefined]);
  });

  it("marks an answered check's kept rows by id", () => {
    const shown = hideCardRows(history, new Set(["Something else"]), new Set());
    expect(shown.map((m) => m.visuallyHidden)).toEqual([undefined, undefined, true]);
  });

  it("returns the history untouched when no card is up", () => {
    expect(hideCardRows(history, new Set(), new Set())).toBe(history);
  });
});

describe("a crisis-support card on screen (docs/safety/crisis-support.md)", () => {
  it("counts the start card, the dialog and the latest reply", () => {
    expect(crisisOnScreen(true, false, [])).toBe(true);
    expect(crisisOnScreen(false, true, [])).toBe(true);
    const support = { lines: [] } as never;
    expect(crisisOnScreen(false, false, [{ ...msg("assistant", "card"), crisisSupport: support }])).toBe(true);
  });

  it("does not count an older reply that something has since followed", () => {
    const support = { lines: [] } as never;
    expect(crisisOnScreen(false, false, [
      { ...msg("assistant", "card"), crisisSupport: support },
      msg("assistant", "back to work"),
    ])).toBe(false);
  });

  it("is false with nothing of the kind on screen", () => {
    expect(crisisOnScreen(false, false, [msg("assistant", "hi")])).toBe(false);
  });
});
