/** A switch under way names the session it brings and picks its skeleton (owner, 2026-12-07). */
import { describe, expect, it } from "vitest";
import { liveSessionId, onScreenId, rowOf, switchLoading, tutorTopTitle } from "./sessionView";
import type { TutorSessionRow } from "./sessions";

const row = (id: string, topic: string, open = true): TutorSessionRow => ({ id, topic, courseId: "c1", startedAt: "", open, kind: "chat" });
const arriving = (id: string, live: boolean, r: TutorSessionRow | null = null) => ({ id, live, row: r });

describe("a switch under way", () => {
  it("the title is the picked row's, over the transcript it leaves, never Tutor", () => {
    const picked = row("s5", "Trees");
    expect(tutorTopTitle("session", null, { topic: "Old one" }, picked, arriving("s5", true, picked))).toBe("Trees");
    expect(tutorTopTitle("session", null, { topic: "Old one" }, picked)).toBe("Old one");
    expect(tutorTopTitle("session", null, null, null)).toBe("Tutor");
  });

  it("the row: the listed one (a rename the server has), else the one picked", () => {
    const picked = row("s5", "Trees");
    expect(rowOf([row("s5", "Trees, renamed")], "s5", arriving("s5", true, picked))?.topic).toBe("Trees, renamed");
    expect(rowOf([], "s5", arriving("s5", true, picked))).toBe(picked);
    expect(rowOf([], "s2", arriving("s5", true, picked))).toBeNull();
  });

  it("the session on screen is the one coming; the live one is none while a transcript comes", () => {
    expect(onScreenId("s2", null, arriving("s5", true))).toBe("s5");
    expect(onScreenId(null, { id: "old" }, null)).toBe("old");
    expect(liveSessionId(null, arriving("s5", true))).toBe("s5");
    expect(liveSessionId("s2", arriving("old", false))).toBeNull();
    expect(liveSessionId("s2", null)).toBe("s2");
  });

  it("the skeleton: a live session's (with its composer) or a transcript's; a plan sidebar's switch until its session is coming", () => {
    expect(switchLoading(arriving("s5", true), null)).toBe("live");
    expect(switchLoading(arriving("old", false), { live: true })).toBe("transcript");
    expect(switchLoading(null, { live: false })).toBe("transcript");
    expect(switchLoading(null, { live: true })).toBe("live");
    expect(switchLoading(null, null)).toBeNull();
  });
});
