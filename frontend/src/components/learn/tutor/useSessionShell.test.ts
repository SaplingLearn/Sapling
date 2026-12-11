// @vitest-environment jsdom
/** Which shell the session on screen gets: the row, then /status, then the start. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({ getLoopCheckable: vi.fn() }));
vi.mock("@/lib/api", () => api);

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
  beforeEach(() => { api.getLoopCheckable.mockReset(); api.getLoopCheckable.mockResolvedValue([]); });
  it("a chat start is a chat before /status returns; /status names the concept a chat is on", () => {
    const { result, rerender } = renderHook(({ sid }) => useSessionShell(sid, null, { pending: false, planned: false, userId: "u1" }), { initialProps: { sid: null as string | null } });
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
  it("a chat's status is followed by its /checkable read; the concepts stay until one is spent", async () => {
    api.getLoopCheckable.mockResolvedValue(["a", "b"]);
    const { result, rerender } = renderHook(({ sid }) => useSessionShell(sid, null, { pending: false, planned: false, userId: "u1" }), { initialProps: { sid: "s1" as string | null } });
    expect(result.current.checkable).toBeNull(); // not read yet: no Check me
    act(() => result.current.noteStatus("s1", { kind: "chat" }));
    expect(api.getLoopCheckable).toHaveBeenCalledWith("s1", "u1");
    await waitFor(() => expect([...result.current.checkable ?? []]).toEqual(["a", "b"]));
    act(() => result.current.spent("s1", "a"));
    expect([...result.current.checkable ?? []]).toEqual(["b"]);
    act(() => result.current.spent("s2", "b")); // another session's answer changes nothing here
    expect([...result.current.checkable ?? []]).toEqual(["b"]);
    rerender({ sid: "s2" });
    expect(result.current.checkable).toBeNull(); // another session's
  });
  it("only a chat's status reads /checkable", () => {
    const { result } = renderHook(() => useSessionShell("s1", null, { pending: false, planned: false, userId: "u1" }));
    act(() => result.current.noteStatus("s1", { kind: "plan", plan_id: "p" }));
    act(() => result.current.noteStatus("s1", { kind: "session" }));
    expect(api.getLoopCheckable).not.toHaveBeenCalled();
  });
  it("a failed /checkable read keeps Check me hidden: no error, no retry", async () => {
    api.getLoopCheckable.mockRejectedValue(new Error("503"));
    const { result } = renderHook(() => useSessionShell("s1", null, { pending: false, planned: false, userId: "u1" }));
    act(() => result.current.noteStatus("s1", { kind: "chat" }));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.checkable).toBeNull();
    expect(api.getLoopCheckable).toHaveBeenCalledTimes(1);
  });
});
