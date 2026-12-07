// @vitest-environment jsdom
/**
 * Practice from your files, end to end through the pane (spec §6.8).
 *
 * The promise is "your paper, new questions", and the ways the flow can
 * break it are what these pin: ignoring what the student unticked, starting
 * when the ticks could not be saved, reading a file nobody uploaded, and
 * dropping the stopwatch they chose.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getDocuments: vi.fn(),
  uploadDocument: vi.fn(),
  createQuizV2SourceSet: vi.fn(),
  fetchQuizV2SourceSet: vi.fn(),
  fetchQuizV2SourceSets: vi.fn(),
  updateQuizV2SourceSet: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  getDocuments: api.getDocuments,
  uploadDocument: api.uploadDocument,
}));
vi.mock("@/lib/quizV2/api", () => ({
  createQuizV2SourceSet: api.createQuizV2SourceSet,
  fetchQuizV2SourceSet: api.fetchQuizV2SourceSet,
  fetchQuizV2SourceSets: api.fetchQuizV2SourceSets,
  updateQuizV2SourceSet: api.updateQuizV2SourceSet,
}));

import { EXAM, HOMEWORK, SUMMARIES, typeName } from "./fixtures";
import { PracticePane, type PracticePaneProps } from "./PracticePane";

beforeEach(() => {
  api.getDocuments.mockResolvedValue({
    documents: [
      { id: "doc_1", title: "BIO 201 Midterm 1", page_count: 6 },
      { id: "doc_2", title: "Problem set 4" },
    ],
  });
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: [] });
  api.updateQuizV2SourceSet.mockResolvedValue(EXAM);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const pane = (props: Partial<PracticePaneProps> = {}) =>
  render(
    <PracticePane
      userId="user_1"
      courseId="course_1"
      typeName={typeName}
      onStart={vi.fn()}
      {...props}
    />,
  );

const settle = () => act(async () => {});

/** Pick the two library files and read them: exam, then homework. */
async function readBoth() {
  await screen.findByTestId("quiz-v2-practice-doc-doc_1");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-doc-doc_1"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-doc-doc_2"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-kind-doc-doc_2-homework"));
  api.createQuizV2SourceSet.mockImplementation((_u, body) =>
    Promise.resolve(body.kind === "exam" ? EXAM : HOMEWORK),
  );
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  await screen.findByTestId("quiz-v2-practice-blueprint");
}

it("waits for the student's past sets before choosing a frame", async () => {
  api.fetchQuizV2SourceSets.mockReturnValue(new Promise(() => {}));
  pane();
  expect(screen.getByTestId("quiz-v2-practice-loading")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-practice-upload")).toBeNull();
});

it("opens on the upload when the student has made nothing before", async () => {
  pane();
  expect(await screen.findByTestId("quiz-v2-practice-upload")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice")).toHaveAttribute("data-stage", "upload");
});

it("opens on the library when they have", async () => {
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: SUMMARIES });
  pane();
  expect(await screen.findByTestId("quiz-v2-practice-library")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice")).toHaveAttribute("data-stage", "library");
});

it("opens on the upload when the library cannot be read", async () => {
  api.fetchQuizV2SourceSets.mockRejectedValue(new Error("down"));
  pane();
  expect(await screen.findByTestId("quiz-v2-practice-upload")).toBeInTheDocument();
});

it("goes from the library to a fresh upload with Make another", async () => {
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: SUMMARIES });
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-another"));
  expect(screen.getByTestId("quiz-v2-practice-dropzone")).toBeInTheDocument();
});

it("passes the library's Start and Review up with the session", async () => {
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: SUMMARIES });
  const onOpenSession = vi.fn();
  pane({ onOpenSession });
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-open-qs_4"));
  expect(onOpenSession).toHaveBeenCalledWith("qs_4", false);
});

it("opens a past file's blueprint from the library, with its saved ticks", async () => {
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: SUMMARIES });
  api.fetchQuizV2SourceSet.mockResolvedValue(EXAM);
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-source-ss_exam"));
  await screen.findByTestId("quiz-v2-practice-blueprint");
  expect(api.fetchQuizV2SourceSet).toHaveBeenCalledWith("user_1", "ss_exam");
  // EXAM's third row was unticked and the server kept that.
  expect(screen.getByLabelText("Use Q3 in practice")).toHaveAttribute("aria-checked", "false");
});

it("says a past file could not be opened, and stays on the library", async () => {
  api.fetchQuizV2SourceSets.mockResolvedValue({ sets: SUMMARIES });
  api.fetchQuizV2SourceSet.mockRejectedValue(new Error("nope"));
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-source-ss_exam"));
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not open that file");
  expect(screen.getByTestId("quiz-v2-practice-library")).toBeInTheDocument();
});

it("uploads a chosen PDF into the course and adds it, ready", async () => {
  api.uploadDocument.mockResolvedValue({ id: "doc_new" });
  pane();
  await screen.findByTestId("quiz-v2-practice-upload");
  const pdf = new File(["x".repeat(2_400_000)], "Midterm.pdf", { type: "application/pdf" });
  fireEvent.change(screen.getByTestId("quiz-v2-practice-input"), { target: { files: [pdf] } });
  expect(screen.getByTestId("quiz-v2-practice-file-up-1")).toHaveTextContent("Uploading…");
  await waitFor(() =>
    expect(screen.getByTestId("quiz-v2-practice-file-up-1")).toHaveAttribute("data-state", "ready"),
  );
  const form = api.uploadDocument.mock.calls[0][0] as FormData;
  expect(form.get("user_id")).toBe("user_1");
  expect(form.get("course_id")).toBe("course_1");
  expect((form.get("file") as File).name).toBe("Midterm.pdf");
  expect(screen.getByTestId("quiz-v2-practice-file-up-1")).toHaveTextContent("2.4 MB");
});

it("marks an upload that failed, and lets the student remove it", async () => {
  api.uploadDocument.mockRejectedValue(new Error("413"));
  pane();
  await screen.findByTestId("quiz-v2-practice-upload");
  fireEvent.change(screen.getByTestId("quiz-v2-practice-input"), {
    target: { files: [new File(["x"], "Big.pdf", { type: "application/pdf" })] },
  });
  await waitFor(() =>
    expect(screen.getByTestId("quiz-v2-practice-file-up-1")).toHaveAttribute("data-state", "failed"),
  );
  fireEvent.click(screen.getByTestId("quiz-v2-practice-remove-up-1"));
  expect(screen.getByTestId("quiz-v2-practice-dropzone")).toBeInTheDocument();
});

it("takes a library file as a ready file, and does not offer it twice", async () => {
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_1"));
  expect(screen.getByTestId("quiz-v2-practice-file-doc-doc_1")).toHaveTextContent("BIO 201 Midterm 1");
  expect(screen.queryByTestId("quiz-v2-practice-doc-doc_1")).toBeNull();
});

it("shows the reading frame while the files are read, then the review", async () => {
  let resolve!: (v: unknown) => void;
  api.createQuizV2SourceSet.mockReturnValue(new Promise((r) => (resolve = r)));
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_1"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  expect(await screen.findByTestId("quiz-v2-practice-reading")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice")).toHaveAttribute("data-stage", "reading");
  await act(async () => resolve(EXAM));
  expect(screen.getByTestId("quiz-v2-practice-blueprint")).toBeInTheDocument();
});

it("reads each kind of file into its own set", async () => {
  pane();
  await readBoth();
  expect(api.createQuizV2SourceSet).toHaveBeenCalledTimes(2);
  expect(api.createQuizV2SourceSet).toHaveBeenCalledWith("user_1", {
    kind: "exam",
    document_ids: ["doc_1"],
    course_id: "course_1",
  });
  expect(api.createQuizV2SourceSet).toHaveBeenCalledWith("user_1", {
    kind: "homework",
    document_ids: ["doc_2"],
    course_id: "course_1",
  });
  expect(screen.getAllByRole("tab")).toHaveLength(2);
});

it("goes back to the files with a note when nothing could be read", async () => {
  api.createQuizV2SourceSet.mockRejectedValue(new Error("boom"));
  const onError = vi.fn();
  pane({ onError });
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_1"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not read those files. Try another one.");
  expect(onError).toHaveBeenCalledWith("We could not read those files. Try another one.");
  expect(screen.getByTestId("quiz-v2-practice-upload")).toBeInTheDocument();
});

it("still opens the review when only one kind could be read", async () => {
  api.createQuizV2SourceSet.mockImplementation((_u, body) =>
    body.kind === "exam" ? Promise.resolve(EXAM) : Promise.reject(new Error("x")),
  );
  pane();
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_1"));
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_2"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-kind-doc-doc_2-homework"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  await screen.findByTestId("quiz-v2-practice-blueprint");
  expect(screen.getAllByRole("tab")).toHaveLength(1);
});

it("goes back from the review to the files, keeping them", async () => {
  pane();
  await readBoth();
  fireEvent.click(screen.getByTestId("quiz-v2-practice-back"));
  expect(screen.getByTestId("quiz-v2-practice-upload")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice-file-doc-doc_1")).toBeInTheDocument();
});

it("goes review, then set up, with the step following", async () => {
  pane();
  await readBoth();
  expect(screen.getByTestId("quiz-v2-practice-step-2")).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  expect(screen.getByTestId("quiz-v2-practice-settings")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice-step-3")).toHaveAttribute("aria-current", "step");
});

it("saves the ticks, then starts the chosen set with the stopwatch the student chose", async () => {
  const onStart = vi.fn();
  pane({ onStart });
  await readBoth();
  // Untick the exam's second question.
  fireEvent.click(screen.getByTestId("quiz-v2-practice-row-ss_exam_1"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-stopwatch"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-start"));
  await waitFor(() => expect(onStart).toHaveBeenCalled());
  // Saved first, with the server's own unticked row and the new one.
  expect(api.updateQuizV2SourceSet).toHaveBeenCalledWith("user_1", "ss_exam", [
    "ss_exam_2",
    "ss_exam_1",
  ]);
  expect(onStart).toHaveBeenCalledWith("ss_exam", { stopwatchOn: false });
});

it("starts the homework set when the student chose it", async () => {
  const onStart = vi.fn();
  pane({ onStart });
  await readBoth();
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make-opts-ss_hw"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-start"));
  await waitFor(() => expect(onStart).toHaveBeenCalledWith("ss_hw", { stopwatchOn: true }));
  expect(api.updateQuizV2SourceSet).toHaveBeenCalledWith("user_1", "ss_hw", []);
});

it("does not start when the ticks could not be saved", async () => {
  api.updateQuizV2SourceSet.mockRejectedValue(new Error("lost"));
  const onStart = vi.fn();
  const onError = vi.fn();
  pane({ onStart, onError });
  await readBoth();
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  fireEvent.click(screen.getByTestId("quiz-v2-practice-start"));
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not save your changes. Try again.");
  expect(onStart).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalled();
  await settle();
  expect(screen.getByTestId("quiz-v2-practice-settings")).toBeInTheDocument();
});

it("holds the start button while the screen is starting the session", async () => {
  pane({ starting: true });
  await readBoth();
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  expect(screen.getByTestId("quiz-v2-practice-start")).toHaveTextContent("Building…");
});

it("carries the course chip and the way back through to the header", async () => {
  const onBack = vi.fn();
  pane({ courseLabel: "BIO 201", onBack, backLabel: "Study hub" });
  await screen.findByTestId("quiz-v2-practice-upload");
  expect(screen.getByTestId("quiz-v2-practice-course")).toHaveTextContent("BIO 201");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-back-to-builder"));
  expect(onBack).toHaveBeenCalled();
});

it("cannot upload without a course, but can still use a library file", async () => {
  pane({ courseId: null });
  expect(await screen.findByTestId("quiz-v2-practice-dropzone")).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(await screen.findByTestId("quiz-v2-practice-doc-doc_1"));
  expect(screen.getByTestId("quiz-v2-practice-file-doc-doc_1")).toBeInTheDocument();
});
