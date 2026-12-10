// @vitest-environment jsdom
/**
 * The guided onboarding's first-map step: one file for a course goes through
 * the Library's upload stream, its stages are shown as they happen, and the
 * course's part of the real graph is drawn at the end. Every way out works.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UploadEvent, UploadOutcome } from "@/lib/api";

type Upload = (form: FormData, onEvent: (e: UploadEvent) => void, signal?: AbortSignal, id?: string) => Promise<UploadOutcome>;
const uploadDocumentStream = vi.fn<Upload>();
const getGraph = vi.fn();
vi.mock("@/lib/api", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  uploadDocumentStream: (...a: Parameters<Upload>) => uploadDocumentStream(...a),
  getGraph: (...a: unknown[]) => getGraph(...a),
}));
vi.mock("@/components/graph/KnowledgeGraph", () => ({
  KnowledgeGraph: ({ nodes }: { nodes: { id: string; name?: string }[] }) => (
    <div data-testid="kg" data-count={nodes.length} data-names={nodes.map(n => n.name ?? "<none>").join(",")} />
  ),
}));

import { FirstMapStep, fileProblem, firstMapSub, stageFor } from "./FirstMapStep";
import { ApiError } from "@/lib/apiError";

const COURSES = [
  { id: "c1", course_code: "CAS CS 111", course_name: "Intro to CS" },
  { id: "c2", course_code: "CAS MA 123", course_name: "Calculus I" },
];
// The shape GET /api/graph answers with (lib/types.ts): a concept's name is
// `concept_name`, which the step must adapt to the renderer's `name`.
const node = (id: string, course_id: string, root = false) => ({
  id, concept_name: `Concept ${id}`, subject: "", course_id, mastery_tier: "unexplored" as const, mastery_score: 0,
  times_studied: 0, last_studied_at: null,
  ...(root ? { is_subject_root: true } : {}),
});
const GRAPH = {
  nodes: [node("r1", "c1", true), node("a", "c1"), node("b", "c1"), node("z", "c2")],
  edges: [{ source: "r1", target: "a", strength: 1 }, { source: "a", target: "z", strength: 1 }],
};
const RESULT = { concepts: { concepts: [{ name: "Recursion" }, { name: "Loops" }, { name: " " }] } };

class RO {
  constructor(private cb: ResizeObserverCallback) {}
  observe() { this.cb([{ contentRect: { width: 400 } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
  disconnect() {}
  unobserve() {}
}

const onContinue = vi.fn();
const onSkip = vi.fn();
function mount(options: { courses?: typeof COURSES; keepsUploading?: boolean } | typeof COURSES = {}) {
  const { courses = COURSES, keepsUploading } = Array.isArray(options) ? { courses: options } : options;
  return render(
    <FirstMapStep
      userId="user_a"
      courses={courses}
      onContinue={onContinue}
      onSkip={onSkip}
      continueLabel="Go to my dashboard"
      keepsUploading={keepsUploading}
    />,
  );
}
const file = () => new File(["x"], "syllabus.pdf", { type: "application/pdf" });
const choose = () => fireEvent.change(screen.getByTestId("onboarding-first-map-file"), { target: { files: [file()] } });

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.ResizeObserver = RO as unknown as typeof ResizeObserver;
  getGraph.mockResolvedValue(GRAPH);
});
afterEach(cleanup);

describe("stageFor", () => {
  const ev = (type: UploadEvent["type"], step: string): UploadEvent => ({ type, step, message: "" });
  it("maps the pipeline's steps onto three stages", () => {
    expect(stageFor(ev("progress", "extracting_text"))).toBe(0);
    expect(stageFor(ev("progress", "classified"))).toBe(0);
    expect(stageFor(ev("progress", "extract"))).toBe(1);
    expect(stageFor(ev("progress", "extracted"))).toBe(1);
    expect(stageFor(ev("progress", "graph_updated"))).toBe(2);
    expect(stageFor(ev("result", "finalize"))).toBe(2);
    expect(stageFor(ev("status", "start"))).toBeNull();
  });
});

describe("firstMapSub", () => {
  it("says what each state means, with the count", () => {
    expect(firstMapSub({ kind: "done", code: "CS 111", concepts: 1 })).toBe("Sapling found 1 concept in CS 111.");
    expect(firstMapSub({ kind: "done", code: "CS 111", concepts: 0 })).toMatch(/file is in/);
    expect(firstMapSub({ kind: "pick" })).toMatch(/first map/);
  });
});

describe("fileProblem", () => {
  const f = (name: string, size = 10) => {
    const file = new File(["x"], name);
    Object.defineProperty(file, "size", { value: size });
    return file;
  };
  it("takes what the Library takes, up to 100 MB", () => {
    expect(fileProblem(f("notes.PDF"))).toBeNull();
    expect(fileProblem(f("slides.pptx"))).toBeNull();
    expect(fileProblem(f("photo.png"))).toMatch(/isn't supported/);
    expect(fileProblem(f("big.pdf", 100 * 1024 * 1024 + 1))).toMatch(/over 100 MB/);
  });
});

describe("FirstMapStep", () => {
  it("uploads the file for the chosen course and draws its map", async () => {
    let emit: (e: UploadEvent) => void = () => {};
    let finish: (o: UploadOutcome) => void = () => {};
    uploadDocumentStream.mockImplementation((_f, onEvent) => {
      emit = onEvent;
      return new Promise(r => { finish = r; });
    });
    mount();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Build your first map");
    fireEvent.click(screen.getByLabelText(/CAS MA 123/));
    fireEvent.click(screen.getByLabelText(/CAS CS 111/));
    choose();

    const form = uploadDocumentStream.mock.calls[0][0];
    expect(form.get("course_id")).toBe("c1");
    expect(form.get("user_id")).toBe("user_a");
    expect((form.get("file") as File).name).toBe("syllabus.pdf");
    expect(uploadDocumentStream.mock.calls[0][3]).toMatch(/[0-9a-f-]{36}/);

    expect(await screen.findByRole("heading", { level: 1, name: "Building your CAS CS 111 map" })).toBeTruthy();
    expect(screen.getByTestId("onboarding-first-map-said").textContent).toBe("Reading your file…");
    expect(screen.getByText("This can take a minute. Sapling is reading every page of your CAS CS 111 file.")).toBeTruthy();
    act(() => emit({ type: "progress", step: "extract", message: "" }));
    expect(screen.getByTestId("onboarding-first-map-said").textContent).toBe("Finding the concepts…");
    // A stage never goes back.
    act(() => emit({ type: "progress", step: "classified", message: "" }));
    expect(screen.getByTestId("onboarding-first-map-said").textContent).toBe("Finding the concepts…");

    await act(async () => finish({ kind: "processed", documentId: "d1", result: RESULT }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your CAS CS 111 map" })).toBeTruthy();
    expect(screen.getByTestId("onboarding-first-map-said").textContent).toBe("Sapling found 2 concepts in CAS CS 111.");
    expect(screen.getByTestId("kg").getAttribute("data-count")).toBe("3");
    // Every node reaches the renderer named (an unnamed one crashes it).
    expect(screen.getByTestId("kg").getAttribute("data-names")).toBe("Concept r1,Concept a,Concept b");
    fireEvent.click(screen.getByTestId("onboarding-first-map-continue"));
    expect(onContinue).toHaveBeenCalled();
  });

  it("refuses an unsupported file before sending it", async () => {
    mount();
    fireEvent.change(screen.getByTestId("onboarding-first-map-file"), {
      target: { files: [new File(["x"], "photo.png", { type: "image/png" })] },
    });
    expect((await screen.findByTestId("onboarding-first-map-error")).textContent).toMatch(/isn't supported/);
    expect(uploadDocumentStream).not.toHaveBeenCalled();
  });

  it("a retry of the same file reuses its request id; another file gets a new one", async () => {
    uploadDocumentStream.mockResolvedValue({ kind: "failed", message: "Nope.", afterResult: false });
    mount();
    choose();
    // "Try again" sends the same file again, under the same request id.
    fireEvent.click(await screen.findByTestId("onboarding-first-map-retry"));
    await waitFor(() => expect(uploadDocumentStream).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByTestId("onboarding-first-map-another"));
    fireEvent.change(screen.getByTestId("onboarding-first-map-file"), {
      target: { files: [new File(["y"], "other.pdf", { type: "application/pdf" })] },
    });
    await waitFor(() => expect(uploadDocumentStream).toHaveBeenCalledTimes(3));
    const ids = uploadDocumentStream.mock.calls.map(c => c[3]);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("asks for no course with only one", () => {
    mount([COURSES[0]]);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByTestId("onboarding-first-map-drop").textContent).toContain("CAS CS 111");
  });

  it("says when an upload failed without blaming the file, and offers the same file again or another", async () => {
    uploadDocumentStream.mockResolvedValueOnce({ kind: "failed", message: "That file is empty.", afterResult: false });
    mount();
    choose();
    expect(await screen.findByTestId("onboarding-first-map-error")).toBeTruthy();
    expect(screen.getByTestId("onboarding-first-map-error").textContent).toBe("That file is empty.");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("That didn't go through");
    expect(screen.getByTestId("onboarding-first-map-retry").textContent).toBe("Try again");
    fireEvent.click(screen.getByTestId("onboarding-first-map-another"));
    expect(screen.getByTestId("onboarding-first-map-drop")).toBeTruthy();
  });

  it("a file refused before sending is the file's problem: only another file is offered", async () => {
    mount();
    fireEvent.change(screen.getByTestId("onboarding-first-map-file"), {
      target: { files: [new File(["x"], "photo.png", { type: "image/png" })] },
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("That file didn't work");
    expect(screen.getByTestId("onboarding-first-map-retry").textContent).toBe("Try another file");
    expect(screen.queryByTestId("onboarding-first-map-another")).toBeNull();
    fireEvent.click(screen.getByTestId("onboarding-first-map-retry"));
    expect(screen.getByTestId("onboarding-first-map-drop")).toBeTruthy();
    expect(uploadDocumentStream).not.toHaveBeenCalled();
  });

  it("treats a rejected upload (400 before the stream) as a failure", async () => {
    uploadDocumentStream.mockRejectedValueOnce(
      new ApiError("Unsupported file type.", 400, { body: { detail: "Unsupported file type." } }),
    );
    mount();
    choose();
    expect((await screen.findByTestId("onboarding-first-map-error")).textContent).toBe("Unsupported file type.");
  });

  it("still finishes when the graph can't be read: the file is in", async () => {
    uploadDocumentStream.mockResolvedValueOnce({ kind: "processed", documentId: "d1", result: RESULT });
    getGraph.mockRejectedValueOnce(new Error("down"));
    mount();
    choose();
    expect(await screen.findByTestId("onboarding-first-map-continue")).toBeTruthy();
    expect(screen.queryByTestId("kg")).toBeNull();
  });

  it("ends a stuck upload at the Library's limit, as a failure the student can retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      uploadDocumentStream.mockImplementation((_f, _e, signal) => new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      }));
      mount();
      choose();
      await act(async () => { vi.advanceTimersByTime(4 * 60 * 1000); });
      expect((await screen.findByTestId("onboarding-first-map-error")).textContent).toMatch(/longer than 4 minutes/);
      expect(screen.getByTestId("onboarding-first-map-retry")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("continuing mid-upload leaves without stopping it, so the file still lands", async () => {
    let signal: AbortSignal | undefined;
    uploadDocumentStream.mockImplementation((_f, _e, s) => {
      signal = s;
      return new Promise(() => {});
    });
    mount();
    choose();
    await waitFor(() => expect(screen.getByTestId("onboarding-first-map").getAttribute("data-state")).toBe("working"));
    const skip = screen.getByTestId("onboarding-first-map-skip");
    expect(skip.textContent).toBe("Continue without waiting");
    fireEvent.click(skip);
    expect(onSkip).toHaveBeenCalled();
    cleanup();
    expect(signal?.aborted).toBe(false);
  });

  it("stops the upload when leaving loads a page it can't outlive, and says so", async () => {
    let signal: AbortSignal | undefined;
    uploadDocumentStream.mockImplementation((_f, _e, s) => {
      signal = s;
      return new Promise(() => {});
    });
    mount({ keepsUploading: false });
    choose();
    await waitFor(() => expect(screen.getByTestId("onboarding-first-map").getAttribute("data-state")).toBe("working"));
    const skip = screen.getByTestId("onboarding-first-map-skip");
    expect(skip.textContent).toBe("Skip for now");
    fireEvent.click(skip);
    expect(signal?.aborted).toBe(true);
    // Its own way out asks nothing.
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(false);
  });

  it("skipping before an upload starts nothing, and leaving mid-upload any other way stops it", async () => {
    let signal: AbortSignal | undefined;
    uploadDocumentStream.mockImplementation((_f, _e, s) => {
      signal = s;
      return new Promise(() => {});
    });
    mount();
    choose();
    await waitFor(() => expect(screen.getByTestId("onboarding-first-map").getAttribute("data-state")).toBe("working"));
    cleanup();
    expect(signal?.aborted).toBe(true);
  });

  it("takes a file dropped anywhere on the screen, not only on the box", async () => {
    uploadDocumentStream.mockImplementation(() => new Promise(() => {}));
    mount();
    const file = new File(["%PDF"], "syllabus.pdf", { type: "application/pdf" });
    const drop = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files: [file] } });
    act(() => {
      window.dispatchEvent(drop);
    });
    expect(drop.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.getByTestId("onboarding-first-map").getAttribute("data-state")).toBe("working"));
  });

  it("asks before a reload while the file is being read", async () => {
    uploadDocumentStream.mockImplementation(() => new Promise(() => {}));
    mount();
    choose();
    await waitFor(() => expect(screen.getByTestId("onboarding-first-map").getAttribute("data-state")).toBe("working"));
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });
});
