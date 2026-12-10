// @vitest-environment jsdom
/**
 * What the pane reads for a course: a kind whose home is hidden is not read
 * at all (the backend 404s it), and so is not a failed read either. Which
 * flag hides which kind is the registry's (lib/artifactKinds.ts).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const shown = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
const reads = vi.hoisted(() => ({
  getFlashcards: vi.fn(async () => ({ flashcards: [] })),
  listNotes: vi.fn(async () => ({ notes: [] })),
  listGuides: vi.fn(async () => ({ guides: [] })),
  listAttempts: vi.fn(async () => ({ attempts: [] })),
  listArtifacts: vi.fn(async () => ({ artifacts: [] })),
  listMistakes: vi.fn(async () => ({ mistakes: [] })),
  deleteArtifact: vi.fn(async () => ({ deleted: true })),
}));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: shown.flags, ready: true }) }));
vi.mock("@/lib/api", () => ({ getFlashcards: reads.getFlashcards, listNotes: reads.listNotes }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: reads.listGuides }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: reads.listAttempts }));
vi.mock("./api", () => ({ listArtifacts: reads.listArtifacts, listMistakes: reads.listMistakes, deleteArtifact: reads.deleteArtifact }));

import { useCourseArtifacts } from "./useCourseArtifacts";

afterEach(() => { shown.flags = {}; vi.clearAllMocks(); });

describe("useCourseArtifacts", () => {
  it("reads every kind while every home is shown", async () => {
    const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(reads.listNotes).toHaveBeenCalledWith("u1", "cs");
    expect(reads.getFlashcards).toHaveBeenCalled();
    expect(reads.listGuides).toHaveBeenCalled();
    expect(reads.listAttempts).toHaveBeenCalled();
    expect(reads.listMistakes).toHaveBeenCalledWith("u1", "cs");
    expect(result.current.data?.failed).toEqual([]);
  });

  it("never reads notes while the Notetaker is hidden, nor Study's kinds while Study is", async () => {
    shown.flags = { hide_notetaker: "on", hide_study: "on" };
    const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(reads.listNotes).not.toHaveBeenCalled();
    expect(reads.getFlashcards).not.toHaveBeenCalled();
    expect(reads.listGuides).not.toHaveBeenCalled();
    expect(result.current.data?.notes).toEqual([]);
    expect(result.current.data?.failed).toEqual([]);
  });

  it("never reads the practice history or the mistake log while Quiz is hidden", async () => {
    shown.flags = { hide_quiz: "on" };
    const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(reads.listAttempts).not.toHaveBeenCalled();
    expect(reads.listMistakes).not.toHaveBeenCalled();
    expect(reads.listArtifacts).toHaveBeenCalled(); // the Tutor's own lessons still are
    expect([...(result.current.data?.hidden ?? [])].sort()).toEqual(["mistakes", "practice"]);
    expect(result.current.data?.failed).toEqual([]);
  });

  describe("remove", () => {
    const ROWS = [
      { id: "a1", course_id: "cs", session_id: null, kind: "sheet", title: "Recursion", topic: "Recursion", content: {}, created_at: null },
      { id: "a2", course_id: "cs", session_id: null, kind: "example", title: "Sums", topic: "Sums", content: {}, created_at: null },
    ];

    it("takes the row off the list at once and deletes it", async () => {
      reads.listArtifacts.mockResolvedValue({ artifacts: ROWS } as never);
      const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
      await waitFor(() => expect(result.current.data?.made).toHaveLength(2));
      await act(() => result.current.remove("a1"));
      expect(reads.deleteArtifact).toHaveBeenCalledWith("u1", "a1");
      expect(result.current.data?.made.map((r) => r.id)).toEqual(["a2"]);
      expect(result.current.removed.has("a1")).toBe(true);
    });

    it("puts it back when the delete fails, and says so to its caller", async () => {
      reads.listArtifacts.mockResolvedValue({ artifacts: ROWS } as never);
      reads.deleteArtifact.mockRejectedValueOnce(new Error("500"));
      const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
      await waitFor(() => expect(result.current.data?.made).toHaveLength(2));
      let failed = false;
      await act(() => result.current.remove("a1").catch(() => { failed = true; }));
      expect(failed).toBe(true);
      expect(result.current.data?.made.map((r) => r.id)).toEqual(["a1", "a2"]);
    });

    it("removes every reference to a deck asked for more than once", async () => {
      const deck = (id: string, created_at: string) => ({
        id, course_id: "cs", session_id: id, kind: "flashcards", title: "Recursion flashcards", topic: "Recursion",
        content: { topic: "Recursion" }, created_at,
      });
      reads.listArtifacts.mockResolvedValue({ artifacts: [deck("f2", "2026-12-02"), deck("f1", "2026-12-01"), ROWS[0]] } as never);
      const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
      await waitFor(() => expect(result.current.data?.made).toHaveLength(3));
      await act(() => result.current.remove("f2"));
      expect(reads.deleteArtifact.mock.calls.map((c) => (c as unknown[])[1]).sort()).toEqual(["f1", "f2"]);
      expect(result.current.data?.made.map((r) => r.id)).toEqual(["a1"]);
    });

    it("puts back only the references whose delete failed", async () => {
      const deck = (id: string) => ({
        id, course_id: "cs", session_id: null, kind: "flashcards", title: "", topic: "Recursion",
        content: { topic: "Recursion" }, created_at: null,
      });
      reads.listArtifacts.mockResolvedValue({ artifacts: [deck("f2"), deck("f1")] } as never);
      reads.deleteArtifact.mockImplementation((async (_u: string, id: string) => {
        if (id === "f1") throw new Error("500");
        return { deleted: true };
      }) as never);
      const { result } = renderHook(() => useCourseArtifacts("u1", "cs"));
      await waitFor(() => expect(result.current.data?.made).toHaveLength(2));
      let failed = false;
      await act(() => result.current.remove("f2").catch(() => { failed = true; }));
      expect(failed).toBe(true);
      expect(result.current.data?.made.map((r) => r.id)).toEqual(["f1"]);
      reads.deleteArtifact.mockImplementation((async () => ({ deleted: true })) as never);
    });
  });
});
