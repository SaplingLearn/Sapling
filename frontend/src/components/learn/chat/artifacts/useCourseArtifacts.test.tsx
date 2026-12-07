// @vitest-environment jsdom
/**
 * What the pane reads for a course: a kind whose home is hidden is not read
 * at all (the backend 404s it), and so is not a failed read either. Which
 * flag hides which kind is the registry's (lib/artifactKinds.ts).
 */
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const shown = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
const reads = vi.hoisted(() => ({
  getFlashcards: vi.fn(async () => ({ flashcards: [] })),
  listNotes: vi.fn(async () => ({ notes: [] })),
  listGuides: vi.fn(async () => ({ guides: [] })),
  listAttempts: vi.fn(async () => ({ attempts: [] })),
  listArtifacts: vi.fn(async () => ({ artifacts: [] })),
  listMistakes: vi.fn(async () => ({ mistakes: [] })),
}));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: shown.flags, ready: true }) }));
vi.mock("@/lib/api", () => ({ getFlashcards: reads.getFlashcards, listNotes: reads.listNotes }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: reads.listGuides }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: reads.listAttempts }));
vi.mock("./api", () => ({ listArtifacts: reads.listArtifacts, listMistakes: reads.listMistakes }));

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
});
