// @vitest-environment jsdom
/**
 * The Advanced panel, opened from the quiz home: hand-picked concepts,
 * files, length and question mix, and "Copy an exam's format".
 *
 * Drawn through the page rather than alone, because what matters is the
 * request each of its two buttons ends in.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const replace = vi.fn();
const params = { value: new URLSearchParams() };
const router = { push: vi.fn(), replace };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => params.value,
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));

const flags = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags.value[key] ?? "off",
  useFlagMap: () => ({ flags: {}, ready: true }),
}));
vi.mock("../../studyGuide/home/useTermCourses", () => ({
  useTermCourses: () => ({
    courses: [{ course_id: "c1", course_code: "CS 111", course_name: "Intro to CS" }],
    enrolled: [],
    ready: true,
    failed: false,
  }),
}));

const api = vi.hoisted(() => ({
  config: vi.fn(),
  setup: vi.fn(),
  create: vi.fn(),
  readSet: vi.fn(),
  saveSet: vi.fn(),
  documents: vi.fn(),
}));
vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.config(...a),
  fetchQuizV2Setup: (...a: unknown[]) => api.setup(...a),
  fetchQuizV2Reviews: vi.fn(() => Promise.resolve({ due: [], due_total: 0, upcoming: [], questions: 0, minutes: 0 })),
  fetchQuizV2Resume: vi.fn(() => Promise.resolve({ session: null })),
  fetchQuizV2History: vi.fn(() => Promise.resolve({ sessions: [] })),
  createQuizV2Session: (...a: unknown[]) => api.create(...a),
  createQuizV2SourceSet: (...a: unknown[]) => api.readSet(...a),
  updateQuizV2SourceSet: (...a: unknown[]) => api.saveSet(...a),
}));
vi.mock("@/lib/api", () => ({
  getDocuments: (...a: unknown[]) => api.documents(...a),
  getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
}));

import { CONFIG, DOCUMENTS, PLAIN_TILES, SETUP } from "./fixtures";
import { QuizLauncher } from "./QuizLauncher";

/** The home, with the Advanced panel open. */
const openPanel = async (query = "") => {
  params.value = new URLSearchParams(query);
  render(<QuizLauncher />);
  fireEvent.click(await screen.findByTestId("quiz-v2-advanced-open"));
  return screen.findByTestId("quiz-v2-advanced");
};

const tick = (id: string) => fireEvent.click(screen.getByTestId(`quiz-v2-advanced-concept-${id}`));
const ticked = (id: string) =>
  screen.getByTestId(`quiz-v2-advanced-concept-${id}`).getAttribute("aria-checked") === "true";
const sent = () => api.create.mock.calls[0][1];

beforeEach(() => {
  flags.value = {};
  api.config.mockResolvedValue(CONFIG);
  api.setup.mockResolvedValue(SETUP);
  api.create.mockResolvedValue({ session_id: "qs_1", wanted: 12 });
  api.documents.mockResolvedValue({ documents: DOCUMENTS });
  api.readSet.mockResolvedValue({ id: "set_1", kind: "exam", status: "ready", questions: [{ id: "b1" }] });
  api.saveSet.mockResolvedValue({ id: "set_1", kind: "exam", status: "ready", questions: [{ id: "b1" }] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── concepts ────────────────────────────────────────────────────────────────

it("reads the Library only once the panel is opened", async () => {
  params.value = new URLSearchParams();
  render(<QuizLauncher />);
  const open = await screen.findByTestId("quiz-v2-advanced-open");
  expect(api.documents).not.toHaveBeenCalled();
  fireEvent.click(open);
  await screen.findByTestId("quiz-v2-advanced-files");
  expect(api.documents).toHaveBeenCalledTimes(1);
  expect(api.documents).toHaveBeenCalledWith("u1");
});

it("lists the concepts by unit, and starts on the ones ticked", async () => {
  await openPanel();
  expect(screen.getByTestId("quiz-v2-advanced-unit-Unit 1")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-advanced-unit-Unit 2")).toBeInTheDocument();
  // Nothing ticked: the button says why it is off.
  expect(screen.getByTestId("quiz-v2-advanced-start")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-advanced-why")).toHaveTextContent("Pick at least one concept.");

  tick("n3");
  tick("n1");
  expect(screen.getByTestId("quiz-v2-advanced-count")).toHaveTextContent("2 selected");
  expect(screen.getByTestId("quiz-v2-advanced-start")).toHaveTextContent("Start quiz");
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(sent()).toEqual({
    course_id: "c1",
    entry: "builder",
    length: "standard",
    preset: "ai_next_exam",
    types: ["mc", "short"],
    concepts: ["n3", "n1"],
  });
  await waitFor(() => expect(replace).toHaveBeenCalled());
});

it("searches by concept and by unit", async () => {
  await openPanel();
  const search = screen.getByTestId("quiz-v2-advanced-search");
  fireEvent.change(search, { target: { value: "recur" } });
  expect(screen.getByTestId("quiz-v2-advanced-concept-n1")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-advanced-concept-n2")).toBeNull();
  fireEvent.change(search, { target: { value: "unit 2" } });
  expect(screen.getByTestId("quiz-v2-advanced-concept-n3")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-advanced-concept-n4")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-advanced-concept-n1")).toBeNull();
  fireEvent.change(search, { target: { value: "zzz" } });
  expect(screen.getByTestId("quiz-v2-advanced-concepts-empty")).toBeInTheDocument();
});

it("ticks a whole unit at once, and clears", async () => {
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-unit-Unit 1"));
  expect(ticked("n1")).toBe(true);
  expect(ticked("n2")).toBe(true);
  expect(ticked("n3")).toBe(false);
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-clear"));
  expect(screen.getByTestId("quiz-v2-advanced-count")).toHaveTextContent("0 selected");
});

it("opens with a link's concepts already ticked", async () => {
  await openPanel("concepts=n1,n3&course=c1");
  expect(ticked("n1")).toBe(true);
  expect(ticked("n3")).toBe(true);
  expect(ticked("n2")).toBe(false);
  expect(screen.getByTestId("quiz-v2-advanced-count")).toHaveTextContent("2 selected");
});

it("keeps the ticks when the panel is closed and opened again", async () => {
  await openPanel();
  tick("n2");
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-cancel"));
  expect(screen.queryByTestId("quiz-v2-advanced")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-open"));
  expect(ticked("n2")).toBe(true);
});

// ── files ───────────────────────────────────────────────────────────────────

it("ticks the concepts a file covers, and says that is what a file does", async () => {
  await openPanel();
  const files = await screen.findByTestId("quiz-v2-advanced-files");
  // This course's files only.
  expect(screen.queryByTestId("quiz-v2-advanced-file-d9")).toBeNull();
  expect(files.parentElement).toHaveTextContent(
    "A quiz is built from concepts, so picking a file ticks the concepts it covers.",
  );
  expect(screen.getByTestId("quiz-v2-advanced-file-d1")).toHaveTextContent("2 concepts");

  fireEvent.click(screen.getByTestId("quiz-v2-advanced-file-d1"));
  expect(ticked("n1")).toBe(true);
  expect(ticked("n2")).toBe(true);
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-file-d2"));
  expect(ticked("n3")).toBe(true);

  // Unticking a file keeps what another ticked file still covers.
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-file-d1"));
  expect(ticked("n1")).toBe(false);
  expect(ticked("n2")).toBe(true);

  // The request names concepts: there is nowhere to send a file.
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().concepts).toEqual(["n2", "n3"]);
  expect(sent()).not.toHaveProperty("source_set_id");
  expect(api.readSet).not.toHaveBeenCalled();
});

it("does not tick anything for a file with no concepts linked", async () => {
  await openPanel();
  const row = await screen.findByTestId("quiz-v2-advanced-file-d3");
  expect(row).toHaveTextContent("No concepts linked to it");
  expect(row).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(row);
  expect(row).toHaveAttribute("aria-checked", "false");
  expect(screen.getByTestId("quiz-v2-advanced-count")).toHaveTextContent("0 selected");
});

it("sends a student with no files to Library, unless Library is hidden", async () => {
  api.documents.mockResolvedValue({ documents: [] });
  await openPanel();
  expect(await screen.findByTestId("quiz-v2-files-empty")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-files-library")).toHaveAttribute("href", "/library");
  cleanup();

  flags.value = { hide_library: "on" };
  await openPanel();
  expect(await screen.findByTestId("quiz-v2-files-empty")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-files-library")).toBeNull();
});

it("says so when the files cannot be read, and still starts on concepts", async () => {
  api.documents.mockRejectedValue(new Error("down"));
  await openPanel();
  expect(await screen.findByTestId("quiz-v2-files-failed")).toBeInTheDocument();
  tick("n1");
  expect(screen.getByTestId("quiz-v2-advanced-start")).toBeEnabled();
});

// ── the footer ──────────────────────────────────────────────────────────────

it("ends in the house footer: the note, Cancel, then the one primary, at one height", async () => {
  await openPanel();
  const footer = screen.getByTestId("quiz-v2-advanced").querySelector("footer")!;
  expect(Array.from(footer.children).map((el) => el.getAttribute("data-testid"))).toEqual([
    "quiz-v2-advanced-why",
    "quiz-v2-advanced-cancel",
    "quiz-v2-advanced-start",
  ]);
  expect(screen.getByTestId("quiz-v2-advanced-cancel")).toHaveTwStyle({ height: "40px" });
  expect(screen.getByTestId("quiz-v2-advanced-start")).toHaveTwStyle({ height: "40px" });
});

it("puts a file that could not be read in the footer's note, in place of the reason", async () => {
  api.readSet.mockRejectedValue(new Error("down"));
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mode-twin"));
  fireEvent.click(await screen.findByTestId("quiz-v2-twin-file-d1"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  const error = await screen.findByTestId("quiz-v2-twin-error");
  expect(error.parentElement?.tagName).toBe("FOOTER");
  expect(error).toHaveAttribute("role", "alert");
  // It is the twin's: the other tab's footer does not carry it.
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mode-pick"));
  expect(screen.queryByTestId("quiz-v2-twin-error")).toBeNull();
});

// ── the switches, on one line ───────────────────────────────────────────────

it("splits the panel's width between its two modes, each with a short name for a phone", async () => {
  await openPanel();
  // `Toggle` wraps what it cannot fit onto a second line inside its pill:
  // the two names in full do not fit a 390px phone side by side.
  const row = screen.getByTestId("quiz-v2-advanced-mode").parentElement!;
  for (const cls of ["@container", "[&>div]:flex-nowrap", "[&>div>button]:flex-1"]) {
    expect(row.className).toContain(cls);
  }
  const names = (id: string) =>
    Array.from(screen.getByTestId(id).querySelectorAll("span > span > span")).map((el) => el.textContent);
  expect(names("quiz-v2-advanced-mode-pick")).toEqual(["Choose what to cover", "What to cover"]);
  expect(names("quiz-v2-advanced-mode-twin")).toEqual(["Copy an exam's format", "Copy an exam"]);
});

it("names a length by its count alone where the three names do not fit", async () => {
  await openPanel();
  const names = Array.from(screen.getByTestId("quiz-v2-advanced-length-standard").querySelectorAll("span > span > span"));
  expect(names.map((el) => el.textContent)).toEqual(["Standard 12", "12"]);
  // One of the two is shown, by the field's own width.
  expect(names[0].className).toContain("@max-2xs:hidden");
  expect(names[1].className).toContain("@2xs:hidden");
  // The Start card's are the counts already.
  expect(screen.getByTestId("quiz-v2-length-standard")).toHaveTextContent(/^12$/);
});

// ── style and length ────────────────────────────────────────────────────────

it("calls the style and the length what the Start card calls them", async () => {
  const panel = await openPanel();
  const labels = (root: HTMLElement) =>
    Array.from(root.querySelectorAll(".label-micro")).map((el) => el.textContent);
  expect(labels(screen.getByTestId("quiz-v2-start-card"))).toEqual(["Studying for", "Style", "Length"]);
  expect(labels(panel)).toEqual(["Concepts", "Unit 2", "Unit 1", "Files", "Style", "Length"]);
});

it("draws the files while they load as rows in outline", async () => {
  api.documents.mockReturnValue(new Promise(() => {}));
  await openPanel();
  const loading = screen.getByTestId("quiz-v2-files-loading");
  expect(loading).toHaveAttribute("aria-busy", "true");
  expect(loading.querySelectorAll(".skeleton").length).toBeGreaterThan(0);
});

it("sends the length and the question mix the student picked", async () => {
  await openPanel();
  tick("n1");
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-length-deep"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mix"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mix-option-learn"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ length: "deep", preset: "learn", types: ["short"], concepts: ["n1"] });
});

it("offers the config's mixes, without Custom mix", async () => {
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mix"));
  const offered = screen.getAllByRole("option").map((o) => o.getAttribute("data-testid"));
  // The course has an exam, so "Best for next exam" stands for the exam mix.
  expect(offered).toEqual([
    "quiz-v2-advanced-mix-option-ai_next_exam",
    "quiz-v2-advanced-mix-option-learn",
  ]);
});

it("offers the generic exam mix to a course with no exam", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: PLAIN_TILES });
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mix"));
  const offered = screen.getAllByRole("option").map((o) => o.getAttribute("data-testid"));
  expect(offered).toEqual([
    "quiz-v2-advanced-mix-option-exam_style",
    "quiz-v2-advanced-mix-option-learn",
  ]);
});

it("starts from the home's length, and leaves the home's alone", async () => {
  params.value = new URLSearchParams();
  render(<QuizLauncher />);
  fireEvent.click(await screen.findByTestId("quiz-v2-length-quick"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-open"));
  expect(screen.getByTestId("quiz-v2-advanced-length-quick")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-length-deep"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-cancel"));
  expect(screen.getByTestId("quiz-v2-length-quick")).toHaveAttribute("aria-pressed", "true");
});

// ── copy an exam's format ───────────────────────────────────────────────────

const toTwin = async () => {
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mode-twin"));
  await screen.findByTestId("quiz-v2-twin-files");
};

it("reads the chosen file, keeps every question, and opens the practice", async () => {
  let read: (set: unknown) => void = () => {};
  api.readSet.mockReturnValue(
    new Promise((resolve) => {
      read = resolve;
    }),
  );
  await toTwin();
  const start = screen.getByTestId("quiz-v2-advanced-start");
  expect(start).toHaveTextContent("Make practice");
  expect(start).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-advanced-why")).toHaveTextContent("Choose a file to copy.");
  // The concept list and the mix belong to the other way in.
  expect(screen.queryByTestId("quiz-v2-advanced-concepts")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-advanced-mix")).toBeNull();

  fireEvent.click(screen.getByTestId("quiz-v2-twin-file-d1"));
  expect(screen.getByTestId("quiz-v2-twin-file-d1")).toHaveAttribute("aria-checked", "true");
  // Library has no "past exam" category, so a file is read as one unless
  // it was filed as homework or a study guide.
  expect(screen.getByTestId("quiz-v2-twin-kind-exam")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(start);

  // One read, of the one file.
  expect(api.readSet).toHaveBeenCalledWith("u1", { kind: "exam", document_ids: ["d1"], course_id: "c1" });
  expect(await screen.findByTestId("quiz-v2-twin-reading")).toBeInTheDocument();
  // Said once, in the footer's note; the button only says it is busy.
  expect(screen.getByTestId("quiz-v2-twin-reading")).toHaveTextContent("Reading your file. This can take a minute.");
  expect(start).toHaveTextContent(/^Reading…$/);
  expect(start).toBeDisabled();
  expect(api.create).not.toHaveBeenCalled();

  read({ id: "set_1", kind: "exam", status: "ready", questions: [{ id: "b1" }, { id: "b2" }] });
  // Every question stays in: there is no step to untick any.
  await waitFor(() => expect(api.saveSet).toHaveBeenCalledWith("u1", "set_1", []));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  // The paper chose the concepts and the types, so none are sent.
  expect(sent()).toEqual({
    course_id: "c1",
    entry: "files",
    source_set_id: "set_1",
    length: "standard",
    preset: "ai_next_exam",
    types: [],
    concepts: [],
  });
  await waitFor(() => expect(replace).toHaveBeenCalledWith(expect.stringContaining("/quiz/session/qs_1?")));
});

it("reads a homework file as homework, and lets the student say otherwise", async () => {
  await toTwin();
  fireEvent.click(screen.getByTestId("quiz-v2-twin-file-d2"));
  expect(screen.getByTestId("quiz-v2-twin-kind-homework")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByTestId("quiz-v2-twin-kind-study_guide"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  await waitFor(() => expect(api.readSet).toHaveBeenCalled());
  expect(api.readSet.mock.calls[0][1]).toMatchObject({ kind: "study_guide", document_ids: ["d2"] });
});

it("says so when the file has no questions in it, and opens nothing", async () => {
  api.readSet.mockResolvedValue({ id: "set_1", kind: "exam", status: "ready", questions: [] });
  await toTwin();
  fireEvent.click(screen.getByTestId("quiz-v2-twin-file-d3"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  expect(await screen.findByTestId("quiz-v2-twin-error")).toHaveTextContent(
    "We could not find any questions in that file.",
  );
  expect(api.saveSet).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
  // Another file can be tried.
  expect(screen.getByTestId("quiz-v2-advanced-start")).toBeEnabled();
});

it("says so when the file cannot be read", async () => {
  api.readSet.mockRejectedValue(new Error("down"));
  await toTwin();
  fireEvent.click(screen.getByTestId("quiz-v2-twin-file-d1"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  expect(await screen.findByTestId("quiz-v2-twin-error")).toHaveTextContent("We could not read that file.");
  expect(api.create).not.toHaveBeenCalled();
});

it("has no upload: a student with no files is sent to Library", async () => {
  api.documents.mockResolvedValue({ documents: [] });
  await openPanel();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-mode-twin"));
  expect(await screen.findByTestId("quiz-v2-files-library")).toHaveAttribute("href", "/library");
  expect(document.querySelector('input[type="file"]')).toBeNull();
  expect(screen.getByTestId("quiz-v2-advanced-start")).toBeDisabled();
});

it("shows the server's refusal when the practice cannot be opened", async () => {
  const { ApiError } = await import("@/lib/apiError");
  api.create.mockRejectedValue(new ApiError("slow down", 429, { code: "QUIZ_V2_RATE_LIMITED" }));
  await toTwin();
  fireEvent.click(screen.getByTestId("quiz-v2-twin-file-d1"));
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-start"));
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_RATE_LIMITED");
  // The refusal stands alone; the panel is not left open over it.
  expect(screen.queryByTestId("quiz-v2-advanced")).toBeNull();
});
