import { describe, expect, it } from "vitest";

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopCheckItem, LoopPrequestion } from "@/lib/api";
import { cardRows, crisisOnScreen, hideCardRows } from "./chatLog";

const msg = (role: "user" | "assistant", content: string): ChatMsg => ({ id: content, role, content });
const item = (prompt: string) =>
  ({ question_hash: "qh", prompt, format: "free", difficulty: 2 }) as LoopCheckItem;

describe("the rows a card is already showing", () => {
  it("collects the pose, the hint and the guess's pose", () => {
    const rows = cardRows(item("Pose?"), { reply: "Hint text" }, { question_hash: "pq", text: "Guess?" } as LoopPrequestion);
    expect([...rows].sort()).toEqual(["Guess?", "Hint text", "Pose?"]);
  });

  it("leaves a denied hint, and a hint with no item, out", () => {
    expect([...cardRows(item("Pose?"), { denied: "no_genuine_attempt" }, null)]).toEqual(["Pose?"]);
    expect([...cardRows(null, { reply: "Hint text" }, null)]).toEqual([]);
  });

  it("is empty with nothing on a card", () => {
    expect(cardRows(null, null, null).size).toBe(0);
  });
});

describe("hiding those rows in the log", () => {
  const history = [msg("assistant", "Pose?"), msg("user", "Pose?"), msg("assistant", "Something else")];

  it("marks only the assistant rows a card shows", () => {
    const shown = hideCardRows(history, new Set(["Pose?"]));
    expect(shown.map((m) => m.visuallyHidden)).toEqual([true, undefined, undefined]);
  });

  it("returns the history untouched when no card is up", () => {
    expect(hideCardRows(history, new Set())).toBe(history);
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
