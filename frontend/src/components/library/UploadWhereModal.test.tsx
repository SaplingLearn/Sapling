// @vitest-environment jsdom
/** The upload dialog's second phase: the bars and the growing tree. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import type { EnrolledCourse } from "@/lib/api";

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
      rows={[]} courses={[COURSE]} folders={[]} courseId="c1" onCourseId={noop}
      folderId={null} onFolderId={noop} suggested={null} started busy={false} finished={false}
      onConfirm={noop} onRetry={noop} onCancelRow={noop} onClose={noop} closing={false}
      {...props}
    />,
  );
}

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
