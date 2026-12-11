// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({ getDocuments: vi.fn(), getReviewSummary: vi.fn(), getSessions: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...api }));
const flagged = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: flagged.flags, ready: true }) }));

import { useTutorLists } from "./useTutorLists";

afterEach(() => { cleanup(); vi.resetAllMocks(); flagged.flags = {}; });

describe("useTutorLists", () => {
  const lists = () => renderHook(() => useTutorLists({ userId: "u1", sessionId: null, sessionClosed: false }));

  it("reads the sessions and the material, and never a review queue (nothing is due)", async () => {
    api.getSessions.mockResolvedValue({ sessions: [{ id: "s1", topic: "Recursion" }] });
    api.getDocuments.mockResolvedValue({ documents: [] });
    const { result } = lists();
    await waitFor(() => expect(result.current.recent).toHaveLength(1));
    expect(result.current.materials).toEqual([]);
    expect(api.getReviewSummary).not.toHaveBeenCalled();
  });

  it("while the Library is hidden, never reads the course's files (hide_library)", async () => {
    flagged.flags = { hide_library: "on" };
    api.getSessions.mockResolvedValue({ sessions: [] });
    const { result } = lists();
    await waitFor(() => expect(result.current.recent).toEqual([]));
    expect(result.current.materials).toEqual([]);
    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("reads the recents again for a session they do not list (a start) and a close, never for a switch to a listed one (owner, 2026-12-07)", async () => {
    api.getSessions.mockResolvedValue({ sessions: [{ id: "s1", topic: "Recursion" }, { id: "s2", topic: "Graphs" }] });
    api.getDocuments.mockResolvedValue({ documents: [] });
    type P = { sessionId: string | null; sessionClosed: boolean };
    const { result, rerender } = renderHook((p: P) => useTutorLists({ userId: "u1", ...p }), { initialProps: { sessionId: "s1", sessionClosed: false } as P });
    await waitFor(() => expect(result.current.recent).toHaveLength(2));
    rerender({ sessionId: null, sessionClosed: false }); // let go (a switch to another course)
    rerender({ sessionId: "s2", sessionClosed: false }); // a listed one
    await Promise.resolve();
    expect(api.getSessions).toHaveBeenCalledTimes(1);
    api.getSessions.mockResolvedValue({ sessions: [{ id: "s9", topic: "New" }, { id: "s1", topic: "Recursion" }, { id: "s2", topic: "Graphs" }] });
    rerender({ sessionId: "s9", sessionClosed: false }); // a start
    await waitFor(() => expect(result.current.recent).toHaveLength(3));
    expect(api.getSessions).toHaveBeenCalledTimes(2); // once: listed now, it is not read for again
    rerender({ sessionId: "s9", sessionClosed: true });
    await waitFor(() => expect(api.getSessions).toHaveBeenCalledTimes(3));
  });

  it("a failed read says so, with a retry", async () => {
    api.getSessions.mockRejectedValue(new Error("500"));
    api.getDocuments.mockRejectedValue(new Error("500"));
    const { result } = lists();
    await waitFor(() => expect(result.current.retryRecent).not.toBeNull());
    expect(result.current.retryMaterials).not.toBeNull();
  });
});
