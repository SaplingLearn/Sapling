// @vitest-environment jsdom
// The trail's seams in a conversation (useTurnActivity): a streamed turn's
// `tool` events fill the live rows (a finished row replaces its running one),
// the reply keeps the trail the server saved, and an item opens its pane id.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ChatArtifactRow } from "@/lib/api";
import type { TutorActivityRow } from "@/lib/tutorActivity";
import { TUTOR_ACTIVITY_EVENT_HANDLERS } from "@/lib/tutorActivity";
import { paneIdOf, useTurnActivity } from "./useTurnActivity";

const running: TutorActivityRow = { id: "tool-c1", kind: "files", status: "running", label: "Searching your course files", count: null, detail: null, items: [] };
const done: TutorActivityRow = { ...running, status: "done", label: "Searched your course files", count: 1, detail: "1 file",
  items: [{ kind: "material", id: "d1", name: "Lecture 3.pdf", detail: null }] };

describe("useTurnActivity", () => {
  it("fills the live rows from the turn's events, replacing a running row in place", () => {
    const { result } = renderHook(() => useTurnActivity());
    let live = true;
    const h = result.current.turn.handlers(() => live);
    act(() => h.onTool!(running));
    act(() => h.onTool!({ ...running, id: "tool-c2" }));
    act(() => h.onTool!(done));
    expect(result.current.live.map((r) => [r.id, r.status])).toEqual([["tool-c1", "done"], ["tool-c2", "running"]]);
    live = false; // Stop, or another turn took over: its late events change nothing
    act(() => h.onTool!({ ...running, id: "tool-c3" }));
    expect(result.current.live).toHaveLength(2);
    act(() => { result.current.turn.handlers(() => true); });
    expect(result.current.live).toEqual([]); // the next turn starts empty
  });

  it("gives the reply the saved trail, and nothing for a turn that did nothing", () => {
    const { result } = renderHook(() => useTurnActivity());
    expect(result.current.turn.served({ activity: [done] })).toEqual({ activity: [done] });
    expect(result.current.turn.served({})).toEqual({});
    expect(result.current.turn.served({ activity: [] })).toEqual({});
  });

  it("routes the stream's `tool` event to onTool", () => {
    const seen: TutorActivityRow[] = [];
    const [[type, handle]] = TUTOR_ACTIVITY_EVENT_HANDLERS;
    expect(type).toBe("tool");
    handle({ type: "tool", step: "activity", message: "", data: done as unknown as Record<string, unknown> },
      undefined as never, { onTool: (row) => seen.push(row) });
    expect(seen).toEqual([done]);
  });
});

describe("paneIdOf", () => {
  const sheet = { id: "art-1", kind: "sheet", content: {} } as unknown as ChatArtifactRow;
  const deck = { id: "art-2", kind: "flashcards", content: { topic: "Recursion" } } as unknown as ChatArtifactRow;
  it("opens a course file as the session's material, an artifact as its card", () => {
    expect(paneIdOf({ kind: "material", id: "d1", name: "L3", detail: null }, [])).toBe("material:d1");
    expect(paneIdOf({ kind: "artifact", id: "art-1", artifact_kind: "sheet", name: "S" }, [sheet])).toBe("made:art-1");
    expect(paneIdOf({ kind: "artifact", id: "art-2", artifact_kind: "flashcards", name: "R" }, [sheet, deck])).toBe("cards:Recursion");
  });
});
