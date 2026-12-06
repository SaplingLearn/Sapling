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

  it("a failed read says so, with a retry", async () => {
    api.getSessions.mockRejectedValue(new Error("500"));
    api.getDocuments.mockRejectedValue(new Error("500"));
    const { result } = lists();
    await waitFor(() => expect(result.current.retryRecent).not.toBeNull());
    expect(result.current.retryMaterials).not.toBeNull();
  });
});
