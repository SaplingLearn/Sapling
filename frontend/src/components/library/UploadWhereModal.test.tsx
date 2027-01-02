// @vitest-environment jsdom
/**
 * The upload dialog's second phase: the bars and the growing tree. And where
 * an upload stands, as the dialog says it on itself (`data-upload`): the
 * Library tour's last step shows only once a file is in (components/tour/tours.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: vi.fn() }));

import type { EnrolledCourse } from "@/lib/api";
import { openPdf } from "@/lib/pdf/openPdf";

import { TOURS } from "../tour/tours";
import { UploadWhereModal, type UploadWhereModalProps } from "./UploadWhereModal";
import { rowsFor, type UploadRow } from "./useUploadQueue";

const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "CS 131", course_name: "Combinatoric Structures",
  color: "#4E7A8C", nickname: null,
} as EnrolledCourse;

function rows(...patches: Partial<UploadRow>[]): UploadRow[] {
  const base = rowsFor(patches.map((_, i) => new File(["x"], `file-${i + 1}.pdf`)));
  return base.map((r, i) => ({ ...r, ...patches[i] }));
}

function modal(props: Partial<UploadWhereModalProps>) {
  const noop = () => {};
  return render(
    <UploadWhereModal
      userId="u1" rows={[]} courses={[COURSE]} folders={[]} courseId="c1" onCourseId={noop}
      folderId={null} onFolderId={noop} suggested={null} started busy={false} finished={false}
      onConfirm={noop} onRetry={noop} onCancelRow={noop} onClose={noop} closing={false}
      {...props}
    />,
  );
}

beforeEach(() => { vi.mocked(openPdf).mockReset().mockRejectedValue(new Error("not a PDF")); });
afterEach(cleanup);

describe("UploadWhereModal, once the upload has started", () => {
  it("shows no tree and no bar while the student is still picking a course", () => {
    modal({ started: false, rows: rows({}) });
    expect(screen.queryByTestId("library-upload-sprout")).toBeNull();
    expect(screen.queryByTestId("library-upload-bar")).toBeNull();
  });

  it("gives a running file a bar and says what it is doing", () => {
    modal({ busy: true, rows: rows({ status: "uploading", step: "extract", progress: "Extracting summary, concepts in parallel..." }) });
    expect(screen.getByTestId("library-upload-bar").getAttribute("data-stage")).toBe("concepts");
    expect(screen.getByText("Summarizing and finding concepts…")).toBeTruthy();
    expect(screen.queryByText(/in parallel/)).toBeNull();
  });

  it("falls back to the server's message for a row with no known step", () => {
    modal({ busy: true, rows: rows({ status: "uploading", progress: "Document received." }) });
    expect(screen.getByText("Document received.")).toBeTruthy();
  });

  it("grows a finished file's concepts onto the course's tree and counts them on its row", () => {
    modal({
      busy: true,
      rows: rows(
        { status: "done", concepts: ["Graphs", "Trees"], finishedSeq: 0 },
        { status: "uploading", step: "classify" },
      ),
    });
    const sprout = screen.getByTestId("library-upload-sprout");
    expect(sprout.getAttribute("data-active")).toBe("1");
    expect(within(sprout).getAllByTestId("library-upload-sprout-concept")).toHaveLength(2);
    expect(within(sprout).getByTestId("library-upload-sprout-caption").textContent)
      .toBe("2 concepts linked to your CS 131 tree");
    expect(screen.getByText("Added to your library · 2 concepts")).toBeTruthy();
    expect(screen.getAllByTestId("library-upload-bar")).toHaveLength(2);
  });

  it("keeps a failed file's bar where it stopped, and none for a file that was never sent", () => {
    modal({
      finished: true,
      rows: rows(
        { status: "error", step: "extract", error: "Document processing failed. Please try again." },
        { status: "error", error: "Pick a course first." },
      ),
    });
    const bars = screen.getAllByTestId("library-upload-bar");
    expect(bars).toHaveLength(1);
    expect(bars[0].getAttribute("data-status")).toBe("error");
    expect(screen.getByTestId("library-upload-sprout").getAttribute("data-active")).toBe("0");
  });
});

describe("the file's own pages", () => {
  const close = vi.fn();
  beforeEach(() => {
    close.mockClear();
    vi.mocked(openPdf).mockResolvedValue({
      pageCount: 35, pageSize: async () => ({ width: 800, height: 450 }), render: async () => {}, layWords: async () => {}, find: async () => null, findOn: async () => [], close,
    });
  });
  const started = { busy: true, rows: rows({ status: "uploading", step: "extract" }) };

  it("shows them beside the tree while the file is read, in a wider dialog", async () => {
    modal(started);
    await act(async () => {});
    expect(screen.getByTestId("library-upload-sprout-pages")).toHaveTextContent("35 pages");
    expect(screen.getByTestId("library-upload-sprout")).toBeTruthy();
    expect(screen.getByTestId("library-upload-where")).toHaveClass("w-260");
  });

  it("keeps the picker as it is, though the file is already open", async () => {
    modal({ started: false, rows: rows({}) });
    await act(async () => {});
    expect(openPdf).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("library-upload-sprout-pages")).toBeNull();
    expect(screen.getByTestId("library-upload-where")).toHaveClass("w-160");
  });

  it("does not hold up Done while the graphic is still playing", async () => {
    modal({ finished: true, rows: rows({ status: "done", concepts: ["Graphs", "Trees"], finishedSeq: 0 }) });
    await act(async () => {});
    expect(screen.getByTestId("library-upload-done")).toBeEnabled();
  });

  it("keeps the usual width for a PDF that will not open, and lets go of one when it closes", async () => {
    const { unmount } = modal(started);
    await act(async () => {});
    unmount();
    expect(close).toHaveBeenCalledTimes(1);
    vi.mocked(openPdf).mockRejectedValue(new Error("password"));
    modal(started);
    await act(async () => {});
    expect(screen.queryByTestId("library-upload-sprout-pages")).toBeNull();
    expect(screen.getByTestId("library-upload-where")).toHaveClass("w-160");
  });
});

const DONE_STEP = TOURS.file.variants[0].steps.find(s => s.id === "done")!;
const dialog = () => screen.getByTestId("library-upload-where");
const doneButton = () => screen.getByTestId("library-upload-done") as HTMLButtonElement;

describe("the upload dialog's data-upload", () => {
  it("is pick until the upload starts", () => {
    modal({ started: false, rows: rows({}) });
    expect(dialog().getAttribute("data-upload")).toBe("pick");
    expect(screen.getByTestId("library-upload-confirm")).toBeTruthy();
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
  });

  it("is reading while any file is in flight: Done is disabled and says Working…", () => {
    modal({ busy: true, rows: rows({ status: "done" }, { status: "uploading" }) });
    expect(dialog().getAttribute("data-upload")).toBe("reading");
    expect(doneButton().disabled).toBe(true);
    expect(doneButton().textContent).toBe("Working…");
    // Nothing for the tour to point at yet, and the dialog is what it waits on.
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
    expect(document.querySelector(DONE_STEP.pending!)).toBe(dialog());
  });

  it("is done once every file has settled and at least one is in: the tour's step points at Done", () => {
    modal({ finished: true, rows: rows({ status: "done" }, { status: "error", error: "Upload failed. Try again." }) });
    expect(dialog().getAttribute("data-upload")).toBe("done");
    expect(doneButton().disabled).toBe(false);
    expect(doneButton().textContent).toBe("Done");
    expect(document.querySelector(DONE_STEP.target)).toBe(doneButton());
  });

  it("is failed when every file failed: Done closes the dialog, and the tour has no step for it", () => {
    modal({ finished: true, rows: rows({ status: "error", error: "Upload failed. Try again." }, { status: "error", error: "Upload failed. Try again." }) });
    expect(dialog().getAttribute("data-upload")).toBe("failed");
    // The heading must not say the upload is done when nothing was added.
    expect(within(dialog()).getByRole("heading", { level: 2 }).textContent).toBe("Upload Failed");
    expect(within(dialog()).getByText("None of these files were added to your Library.")).toBeTruthy();
    expect(doneButton().disabled).toBe(false);
    expect(document.querySelector(DONE_STEP.target)).toBeNull();
  });

  it("is reading again while a failed file is retried", () => {
    modal({ busy: true, rows: rows({ status: "uploading" }) });
    expect(dialog().getAttribute("data-upload")).toBe("reading");
  });
});
