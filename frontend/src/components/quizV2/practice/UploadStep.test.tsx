// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { UploadStep, type UploadStepProps } from "./UploadStep";
import type { PracticeFile } from "./model";

afterEach(() => cleanup());

const FILE = (patch: Partial<PracticeFile> = {}): PracticeFile => ({
  key: "up-1",
  documentId: "doc_1",
  name: "BIO201_Midterm1_2025.pdf",
  meta: "2.4 MB",
  kind: "exam",
  state: "ready",
  ...patch,
});

const view = (props: Partial<UploadStepProps> = {}) =>
  render(
    <UploadStep
      files={[]}
      library={[]}
      canUpload
      onChoose={vi.fn()}
      onPickLibrary={vi.fn()}
      onKind={vi.fn()}
      onRemove={vi.fn()}
      onRead={vi.fn()}
      {...props}
    />,
  );

// ── pe-upload: empty ────────────────────────────────────────────────────────

it("opens on the dropzone with the prototype's words", () => {
  view();
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
    "Practice with your own material",
  );
  const zone = screen.getByTestId("quiz-v2-practice-dropzone");
  expect(zone).toHaveTextContent("Drop PDFs here, or choose files");
  expect(zone).toHaveTextContent(
    "Past exams, practice exams, homework sets or study guides · up to 30 pages each",
  );
  expect(zone).toHaveTextContent("Choose files");
  expect(screen.queryByTestId("quiz-v2-practice-filled")).toBeNull();
});

it("gives the three tips in both states", () => {
  const { unmount } = view();
  const tips = screen.getByTestId("quiz-v2-practice-tips");
  expect(tips).toHaveTextContent("Copies the format, not the questions");
  expect(tips).toHaveTextContent("Every question cites its source");
  expect(tips).toHaveTextContent("Only you can see files you upload. Scans and handwriting work too.");
  unmount();
  view({ files: [FILE()] });
  expect(screen.getByTestId("quiz-v2-practice-tips")).toBeInTheDocument();
});

it("hands chosen PDFs up, and ignores anything else", () => {
  const onChoose = vi.fn();
  view({ onChoose });
  const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
  const txt = new File(["x"], "a.txt", { type: "text/plain" });
  fireEvent.change(screen.getByTestId("quiz-v2-practice-input"), { target: { files: [pdf, txt] } });
  expect(onChoose).toHaveBeenCalledWith([pdf]);
});

it("takes a dropped PDF too", () => {
  const onChoose = vi.fn();
  view({ onChoose });
  const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
  fireEvent.drop(screen.getByTestId("quiz-v2-practice-dropzone"), {
    dataTransfer: { files: [pdf] },
  });
  expect(onChoose).toHaveBeenCalledWith([pdf]);
});

it("does not take a drop when there is no course to upload into", () => {
  const onChoose = vi.fn();
  view({ onChoose, canUpload: false });
  const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
  const zone = screen.getByTestId("quiz-v2-practice-dropzone");
  expect(zone).toHaveAttribute("aria-disabled", "true");
  fireEvent.drop(zone, { dataTransfer: { files: [pdf] } });
  expect(onChoose).not.toHaveBeenCalled();
});

it("offers the library files that are not already added, and takes a pick", () => {
  const onPickLibrary = vi.fn();
  const doc = { id: "doc_9", title: "Old final", meta: "12 pages" };
  view({ library: [doc], onPickLibrary });
  const pick = screen.getByTestId("quiz-v2-practice-doc-doc_9");
  expect(pick).toHaveTextContent("Old final");
  expect(pick).toHaveTextContent("12 pages");
  fireEvent.click(pick);
  expect(onPickLibrary).toHaveBeenCalledWith(doc);
});

it("draws no library section for an empty library", () => {
  view();
  expect(screen.queryByTestId("quiz-v2-practice-library-pick")).toBeNull();
});

it("says what went wrong where the student is", () => {
  view({ note: "We could not read those files. Try another one." });
  expect(screen.getByRole("alert")).toHaveTextContent("We could not read those files");
});

// ── pe-uploaded: files added ───────────────────────────────────────────────

it("shows each file with its name, size and the four-way kind choice", () => {
  view({ files: [FILE(), FILE({ key: "up-2", name: "HW4_Cell_Division.pdf", kind: "homework" })] });
  expect(screen.queryByTestId("quiz-v2-practice-dropzone")).toBeNull();
  const card = screen.getByTestId("quiz-v2-practice-file-up-1");
  expect(card).toHaveTextContent("PDF");
  expect(card).toHaveTextContent("BIO201_Midterm1_2025.pdf");
  expect(card).toHaveTextContent("2.4 MB");
  expect(card).toHaveTextContent("This file is");
  expect(card).toHaveTextContent("Past exam");
  expect(card).toHaveTextContent("Homework");
  expect(card).toHaveTextContent("Study guide");
  expect(screen.getByTestId("quiz-v2-practice-kind-up-1-exam")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-practice-kind-up-2-homework")).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

it("changes a file's kind and removes a file", () => {
  const onKind = vi.fn();
  const onRemove = vi.fn();
  view({ files: [FILE()], onKind, onRemove });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-kind-up-1-study_guide"));
  expect(onKind).toHaveBeenCalledWith("up-1", "study_guide");
  fireEvent.click(screen.getByLabelText("Remove BIO201_Midterm1_2025.pdf"));
  expect(onRemove).toHaveBeenCalledWith("up-1");
});

it("says the no-answer-key line and offers Read these files", () => {
  const onRead = vi.fn();
  view({ files: [FILE()], onRead });
  expect(screen.getByTestId("quiz-v2-practice-filled")).toHaveTextContent(
    "No answer key? Sapling works out the answers and shows its working, and you can flag anything that looks wrong.",
  );
  const read = screen.getByTestId("quiz-v2-practice-read");
  expect(read).toHaveTextContent("Read these files");
  expect(read).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(read);
  expect(onRead).toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-practice-add")).toHaveTextContent("Add another file");
});

it("holds Read while a file is still uploading", () => {
  const onRead = vi.fn();
  view({ files: [FILE(), FILE({ key: "up-2", state: "uploading", documentId: null })], onRead });
  expect(screen.getByTestId("quiz-v2-practice-file-up-2")).toHaveTextContent("Uploading…");
  const read = screen.getByTestId("quiz-v2-practice-read");
  expect(read).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(read);
  expect(onRead).not.toHaveBeenCalled();
});

it("holds Read when no file got up, and says which one failed", () => {
  const onRead = vi.fn();
  view({ files: [FILE({ state: "failed", documentId: null })], onRead });
  expect(screen.getByTestId("quiz-v2-practice-file-up-1")).toHaveTextContent(
    "We could not upload this one. Remove it and try again.",
  );
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  expect(onRead).not.toHaveBeenCalled();
});
