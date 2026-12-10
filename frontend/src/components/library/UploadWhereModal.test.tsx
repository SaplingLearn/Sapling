// @vitest-environment jsdom
/**
 * Where an upload stands, as the dialog says it on itself (`data-upload`):
 * the Library tour's last step shows only once a file is in
 * (components/tour/tours.ts).
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { EnrolledCourse } from "@/lib/api";
import { TOURS } from "../tour/tours";
import { UploadWhereModal, type UploadWhereModalProps } from "./UploadWhereModal";
import type { UploadRow, UploadStatus } from "./useUploadQueue";

const COURSES = [{ course_id: "cs", course_code: "CS 112", course_name: "Data Structures" }] as EnrolledCourse[];
const row = (id: string, status: UploadStatus): UploadRow => ({
  id, file: new File(["x"], `${id}.pdf`), fmt: "PDF", name: id, size: "1 KB", status,
});

function renderDialog(rows: UploadRow[], started: boolean) {
  const noop = () => {};
  const props: UploadWhereModalProps = {
    rows, courses: COURSES, folders: [], courseId: "cs", onCourseId: noop, folderId: null, onFolderId: noop,
    suggested: null, started,
    busy: rows.some(r => r.status === "uploading"),
    finished: rows.length > 0 && rows.every(r => r.status === "done" || r.status === "error"),
    onConfirm: noop, onRetry: noop, onCancelRow: noop, onClose: noop, closing: false,
  };
  render(<UploadWhereModal {...props} />);
  return screen.getByTestId("library-upload-where");
}

const DONE_STEP = TOURS.file.variants[0].steps.find(s => s.id === "done")!;

afterEach(cleanup);

describe("the upload dialog's data-upload", () => {
  it("is pick until the upload starts", () => {
    expect(renderDialog([row("a", "pending")], false).getAttribute("data-upload")).toBe("pick");
    expect(screen.getByTestId("library-upload-confirm")).toBeTruthy();
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
  });

  it("is reading while any file is in flight: Done is disabled and says Working…", () => {
    const dialog = renderDialog([row("a", "done"), row("b", "uploading")], true);
    expect(dialog.getAttribute("data-upload")).toBe("reading");
    const done = screen.getByTestId("library-upload-done") as HTMLButtonElement;
    expect(done.disabled).toBe(true);
    expect(done.textContent).toBe("Working…");
    // Nothing for the tour to point at yet, and the dialog is what it waits on.
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
    expect(document.querySelector(DONE_STEP.pending!)).toBe(dialog);
  });

  it("is done once every file has settled and at least one is in: the tour's step points at Done", () => {
    const dialog = renderDialog([row("a", "done"), row("b", "error")], true);
    expect(dialog.getAttribute("data-upload")).toBe("done");
    const done = screen.getByTestId("library-upload-done") as HTMLButtonElement;
    expect(done.disabled).toBe(false);
    expect(done.textContent).toBe("Done");
    expect(document.querySelector(DONE_STEP.target)).toBe(done);
  });

  it("is failed when every file failed: Done closes the dialog, and the tour has no step for it", () => {
    const dialog = renderDialog([row("a", "error"), row("b", "error")], true);
    expect(dialog.getAttribute("data-upload")).toBe("failed");
    expect((screen.getByTestId("library-upload-done") as HTMLButtonElement).disabled).toBe(false);
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
  });

  it("is reading again while a failed file is retried", () => {
    expect(renderDialog([row("a", "uploading")], true).getAttribute("data-upload")).toBe("reading");
  });
});
