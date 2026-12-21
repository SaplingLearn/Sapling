// @vitest-environment jsdom
/**
 * Keep uploaded originals, the frontend half (#1087 step 9), behind the
 * `document_originals` flag:
 *
 *  - the rights notice on both upload surfaces (the Library's "Where Does
 *    This Belong?" dialog and the upload modal): hidden with the flag off;
 *    with it on, a confirmation is required before the first upload and then
 *    remembered per account on this device;
 *  - a refused upload (a taken-down file) shows the server's `detail`;
 *  - "View original" in a Library document's menu, only with the flag on and
 *    `has_original`, linking to the contract URL.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const state = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (k: string) => state.flags[k] ?? "off",
  useFlagMap: () => ({ flags: state.flags, ready: true }),
}));

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  uploadDocumentStream: vi.fn(),
  fetchPublicProfile: vi.fn(async () => ({ school_name: null })),
  onboardingCoursesSearch: vi.fn(async () => ({ courses: [] })),
}));

import { uploadDocumentStream, type EnrolledCourse } from "@/lib/api";
import { ApiError } from "@/lib/apiError";
import type { Document as Doc } from "@/lib/types";
import { UPLOAD_RIGHTS_KEY_PREFIX } from "@/lib/upload/uploadRights";
import { DocumentUploadModal } from "@/components/DocumentUploadModal";
import { ToastProvider } from "@/components/ToastProvider";
import { DocMenu, type MenuPosition } from "@/components/library/DocMenu";
import { UploadWhereModal } from "@/components/library/UploadWhereModal";
import { rowsFor } from "@/components/library/useUploadQueue";

const mockedUpload = vi.mocked(uploadDocumentStream);

const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "CS 131", course_name: "Combinatoric Structures",
  color: "#4E7A8C", nickname: null,
} as EnrolledCourse;

const ON = { document_originals: "on" };

beforeEach(() => {
  state.flags = {};
  window.localStorage.clear();
  mockedUpload.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function whereModal(onConfirm = vi.fn(), userId = "u1") {
  render(
    <UploadWhereModal
      userId={userId}
      rows={rowsFor([new File(["x"], "notes.pdf")])}
      courses={[COURSE]} folders={[]} courseId="c1" onCourseId={() => {}}
      folderId={null} onFolderId={() => {}} suggested={null} started={false}
      busy={false} finished={false} onConfirm={onConfirm} onRetry={() => {}}
      onCancelRow={() => {}} onClose={() => {}} closing={false}
    />,
  );
  return onConfirm;
}

describe("the Library upload dialog's rights notice", () => {
  it("is not shown with the flag off, and the upload is not held", async () => {
    const onConfirm = whereModal();
    expect(screen.queryByTestId("library-upload-rights")).toBeNull();
    expect(screen.queryByTestId("library-upload-rights-confirm")).toBeNull();
    await userEvent.setup().click(screen.getByTestId("library-upload-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(window.localStorage.length).toBe(0);
  });

  it("asks before the first upload, then remembers it for this account only", async () => {
    state.flags = ON;
    const user = userEvent.setup();
    const onConfirm = whereModal();

    expect(screen.getByTestId("library-upload-rights")).toHaveTextContent(/right to use for your own study/);
    const add = screen.getByTestId("library-upload-confirm");
    expect(add).toBeDisabled();

    const box = screen.getByTestId("library-upload-rights-confirm");
    expect(box).toHaveAccessibleName(/I have the right to upload these files/);
    await user.click(box);
    expect(add).toBeEnabled();
    await user.click(add);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(`${UPLOAD_RIGHTS_KEY_PREFIX}u1`)).not.toBeNull();

    // The next upload: the notice stays, the question does not.
    cleanup();
    whereModal();
    expect(screen.getByTestId("library-upload-rights")).toBeInTheDocument();
    expect(screen.queryByTestId("library-upload-rights-confirm")).toBeNull();
    expect(screen.getByTestId("library-upload-confirm")).toBeEnabled();

    // Another account on the same browser is still asked.
    cleanup();
    whereModal(vi.fn(), "u2");
    expect(screen.getByTestId("library-upload-rights-confirm")).toBeInTheDocument();
    expect(screen.getByTestId("library-upload-confirm")).toBeDisabled();
  });

  it("unticking the box holds the upload again", async () => {
    state.flags = ON;
    const user = userEvent.setup();
    whereModal();
    const box = screen.getByTestId("library-upload-rights-confirm");
    await user.click(box);
    await user.click(box);
    expect(screen.getByTestId("library-upload-confirm")).toBeDisabled();
  });

  it("still works when storage is unavailable (asked again next time)", async () => {
    state.flags = ON;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const user = userEvent.setup();
    const onConfirm = whereModal();
    await user.click(screen.getByTestId("library-upload-rights-confirm"));
    await user.click(screen.getByTestId("library-upload-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

function UploadModalHarness() {
  const [open, setOpen] = React.useState(true);
  return (
    <ToastProvider>
      <button data-testid="reopen" onClick={() => setOpen(true)}>reopen</button>
      <DocumentUploadModal
        open={open}
        userId="u1"
        courses={[COURSE]}
        onClose={() => setOpen(false)}
        onComplete={() => {}}
      />
    </ToastProvider>
  );
}

async function addFile(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(
    screen.getByTestId("upload-modal-file-input") as HTMLInputElement,
    new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" }),
  );
}

describe("the upload modal's rights notice", () => {
  it("is not shown with the flag off", async () => {
    const user = userEvent.setup();
    render(<UploadModalHarness />);
    await addFile(user);
    expect(screen.queryByTestId("upload-modal-rights")).toBeNull();
    expect(screen.getByTestId("upload-modal-submit")).toBeEnabled();
  });

  it("requires the confirmation before the first upload, and not after reopening", async () => {
    state.flags = ON;
    mockedUpload.mockResolvedValue({
      kind: "processed", documentId: "d1", result: { classification: { category: "slides" } },
    });
    const user = userEvent.setup();
    render(<UploadModalHarness />);
    await addFile(user);

    expect(screen.getByTestId("upload-modal-rights")).toBeInTheDocument();
    expect(screen.getByTestId("upload-modal-submit")).toBeDisabled();
    await user.click(screen.getByTestId("upload-modal-rights-confirm"));
    await user.click(screen.getByTestId("upload-modal-submit"));
    await waitFor(() => expect(mockedUpload).toHaveBeenCalledTimes(1));
    // The box stays for this opening: no control vanishes under the student.
    expect(screen.getByTestId("upload-modal-rights-confirm")).toBeChecked();

    await user.click(screen.getByTestId("upload-modal-done"));
    await user.click(screen.getByTestId("reopen"));
    await addFile(user);
    expect(screen.getByTestId("upload-modal-rights")).toBeInTheDocument();
    expect(screen.queryByTestId("upload-modal-rights-confirm")).toBeNull();
    expect(screen.getByTestId("upload-modal-submit")).toBeEnabled();
  });

  it("a refused upload shows the server's detail on the row", async () => {
    const detail = "This file was removed after a copyright complaint and can't be uploaded.";
    mockedUpload.mockRejectedValue(
      new ApiError(JSON.stringify({ detail }), 409, { body: { detail } }),
    );
    const user = userEvent.setup();
    render(<UploadModalHarness />);
    await addFile(user);
    await user.click(screen.getByTestId("upload-modal-submit"));
    await waitFor(() => expect(screen.getByTestId("upload-modal-file-row-0")).toHaveTextContent(detail));
    expect(screen.getByTestId("upload-modal-file-row-0")).not.toHaveTextContent("{");
  });
});

const POSITION: MenuPosition = { top: "0px", bottom: "auto", right: "0px", maxHeight: "400px", origin: "top right" };

const DOC = {
  id: "doc 1", user_id: "u1", course_id: "c1", file_name: "notes.pdf", category: "lecture_notes",
  summary: null, concept_notes: null, created_at: "", processed_at: null,
} as Doc;

function docMenu(doc: Doc, onClose = vi.fn()) {
  const noop = () => {};
  render(
    <DocMenu
      doc={doc} position={POSITION} closing={false} courses={[COURSE]} folders={[]}
      sub={null} onSub={noop} onClose={onClose} onRename={noop} onMoveCourse={noop}
      onMoveFolder={noop} onType={noop} onScan={noop} scanState="idle" onTrash={noop}
    />,
  );
  return onClose;
}

describe("View original in the Library", () => {
  it("is hidden with the flag off, even when the document has an original", () => {
    docMenu({ ...DOC, has_original: true });
    expect(screen.queryByTestId("library-doc-original")).toBeNull();
  });

  it("is hidden when the document has no original", () => {
    state.flags = ON;
    docMenu(DOC);
    expect(screen.queryByTestId("library-doc-original")).toBeNull();
    cleanup();
    docMenu({ ...DOC, has_original: false });
    expect(screen.queryByTestId("library-doc-original")).toBeNull();
  });

  it("opens the original's endpoint in a new tab with the flag on and has_original", async () => {
    state.flags = ON;
    const onClose = docMenu({ ...DOC, has_original: true });
    const link = screen.getByTestId("library-doc-original");
    expect(link).toHaveAttribute("href", "/api/documents/doc/doc%201/original");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("menuitem", { name: /View original/ })).toBe(link);
    link.addEventListener("click", e => e.preventDefault());
    await userEvent.setup().click(link);
    expect(onClose).toHaveBeenCalled();
  });
});
