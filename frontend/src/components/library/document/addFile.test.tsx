// @vitest-environment jsdom
/** Adding the file to a document that has none. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  getDocuments: vi.fn(), getCourses: vi.fn(), fetchDocumentOriginal: vi.fn(), attachDocumentOriginal: vi.fn(), rerunDocumentStream: vi.fn(), openPdf: vi.fn(),
}));
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("@/lib/api", async original => ({ ...await original<typeof import("@/lib/api")>(), ...mocks }));
vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: mocks.openPdf }));

import { ApiError } from "@/lib/apiError";
import { writeUploadRights } from "@/lib/upload/uploadRights";

import { COURSE, DOC, openDocument, pagesOf } from "./documentTestKit";

const FILE = new File(["%PDF"], "Determinants.pdf", { type: "application/pdf" });
const pickFile = (file = FILE) =>
  fireEvent.change(screen.getByTestId("library-document-add-input"), { target: { files: [file] } });
const status = () => screen.getByTestId("library-document-add-status");

beforeEach(() => {
  window.localStorage.clear();
  mocks.getDocuments.mockResolvedValue({
    documents: [{ ...DOC, has_original: false, original_state: "missing", has_preview: false, original_size: null }],
  });
  mocks.getCourses.mockResolvedValue({ courses: [COURSE] });
  mocks.fetchDocumentOriginal.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  mocks.openPdf.mockResolvedValue(pagesOf({}));
  mocks.rerunDocumentStream.mockReset();
  mocks.attachDocumentOriginal.mockReset().mockResolvedValue({
    document_id: "d1", has_original: true, original_state: "stored", has_preview: true, original_size: 4, page_count: 3,
  });
});

it("asks for the right to upload it first", async () => {
  await openDocument();
  await userEvent.click(screen.getByTestId("library-document-add-pick"));
  expect(status()).toHaveTextContent("Tick the box");
  pickFile();
  expect(mocks.attachDocumentOriginal).not.toHaveBeenCalled();
  await userEvent.click(screen.getByTestId("library-document-rights-confirm"));
  pickFile();
  await waitFor(() => expect(mocks.attachDocumentOriginal).toHaveBeenCalledWith("d1", FILE));
});

describe("once that is confirmed", () => {
  beforeEach(() => writeUploadRights("u1"));

  it("shows the pages, starts no reading, and offers one", async () => {
    await openDocument();
    pickFile();
    expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
    const added = screen.getByTestId("library-document-added");
    expect(added.closest("[tabindex='-1']")).toHaveFocus();
    expect(mocks.rerunDocumentStream).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Read it now" }));
    expect(await screen.findByTestId("library-document-confirm")).toBeInTheDocument();
  });

  it("takes a dropped file", async () => {
    await openDocument();
    fireEvent.drop(screen.getByTestId("library-document-add"), { dataTransfer: { types: ["Files"], files: [FILE] } });
    await waitFor(() => expect(mocks.attachDocumentOriginal).toHaveBeenCalledWith("d1", FILE));
  });

  it("refuses a file Sapling cannot read before sending it", async () => {
    await openDocument();
    pickFile(new File(["x"], "photo.png"));
    expect(status()).toHaveTextContent("Choose a PDF, Word, PowerPoint or Excel file.");
    expect(mocks.attachDocumentOriginal).not.toHaveBeenCalled();
  });

  it.each([
    [404, "Document not found.", "no longer in your Library"],
    [409, "A file was already saved for this document.", "already saved"],
    [413, "That file is too large.", "too large"],
    [451, "This file was removed after a report.", "removed after a report"],
    [503, "Couldn't save this file right now.", "could not save the file"],
  ])("says why the server did not take it: %i", async (code, detail, words) => {
    mocks.attachDocumentOriginal.mockRejectedValue(new ApiError(JSON.stringify({ detail }), code, { body: { detail } }));
    await openDocument();
    pickFile();
    await waitFor(() => expect(status()).toHaveTextContent(words));
    expect(screen.getByTestId("library-document-add-pick")).toHaveTextContent("Add the file");
  });
});
