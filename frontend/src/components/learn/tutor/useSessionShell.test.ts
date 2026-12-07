// @vitest-environment jsdom
/** Which shell the session on screen gets: the row, then /status, then the start. */
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { shellKind, statusKind, useSessionShell } from "./useSessionShell";

const none = { status: {}, start: {}, next: null };

describe("shellKind", () => {
  it("the listed row's kind wins, then /status's, then the start's, then a plan that lists it", () => {
    const known = { status: { s1: "chat" as const }, start: { s1: "session" as const, s2: "chat" as const }, next: null };
    expect(shellKind("s1", { kind: "plan" }, known)).toBe("plan");
    expect(shellKind("s1", null, known)).toBe("chat");
    expect(shellKind("s2", null, known)).toBe("chat");
    expect(shellKind("s3", null, none, { planned: true })).toBe("plan");
    expect(shellKind("s3", { kind: null }, none)).toBe("session");
  });
  it("a start under way is its own kind, never the session it leaves", () => {
    expect(shellKind("s1", { kind: "session" }, { ...none, next: "chat" }, { pending: true })).toBe("chat");
    expect(shellKind(null, null, { ...none, next: "chat" })).toBe("chat");
    expect(shellKind(null, null, none)).toBe("session");
  });
  it("/status: its kind, a plan id, or the older ungraded flag", () => {
    expect(statusKind({ kind: "session", plan_id: "p" })).toBe("session");
    expect(statusKind({ plan_id: "p" })).toBe("plan");
    expect(statusKind({ ungraded: true })).toBe("chat");
    expect(statusKind({})).toBeNull();
  });
});

describe("useSessionShell", () => {
  it("a chat start is a chat before /status returns; /status names the concept a chat is on", () => {
    const { result, rerender } = renderHook(({ sid }) => useSessionShell(sid, null, { pending: false, planned: false }), { initialProps: { sid: null as string | null } });
    act(() => result.current.begin("chat"));
    expect(result.current.kind).toBe("chat");
    act(() => result.current.adopt("s9"));
    rerender({ sid: "s9" });
    expect(result.current.kind).toBe("chat");
    expect(result.current.statusFocus).toBeNull();
    act(() => result.current.noteStatus("s9", { kind: "chat", focus_node_id: "n1" }));
    expect(result.current.statusFocus).toBe("n1");
    act(() => result.current.mark("s4", "plan"));
    rerender({ sid: "s4" });
    expect(result.current.kind).toBe("plan");
    expect(result.current.statusFocus).toBeNull(); // another session's
  });
  it("keeps the concepts /status says a chat can check, until one is spent", () => {
    const { result, rerender } = renderHook(({ sid }) => useSessionShell(sid, null, { pending: false, planned: false }), { initialProps: { sid: "s1" as string | null } });
    expect(result.current.checkable).toBeNull(); // not read yet: no Check me
    act(() => result.current.noteStatus("s1", { kind: "chat", checkable_node_ids: ["a", "b"] }));
    expect([...result.current.checkable ?? []]).toEqual(["a", "b"]);
    act(() => result.current.spent("s1", "a"));
    expect([...result.current.checkable ?? []]).toEqual(["b"]);
    act(() => result.current.spent("s2", "b")); // another session's answer changes nothing here
    expect([...result.current.checkable ?? []]).toEqual(["b"]);
    act(() => result.current.noteStatus("s1", { kind: "chat" })); // a status without the list keeps it
    expect([...result.current.checkable ?? []]).toEqual(["b"]);
    rerender({ sid: "s2" });
    expect(result.current.checkable).toBeNull(); // another session's
  });
});
