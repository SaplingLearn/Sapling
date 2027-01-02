// @vitest-environment jsdom
/** The document page: every state of the file, and the way from a concept to its page. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { navigation } from "@/test-utils/mockNavigation";

const mocks = vi.hoisted(() => ({
  getDocuments: vi.fn(), getCourses: vi.fn(), fetchDocumentOriginal: vi.fn(), fetchDocumentPages: vi.fn(), getTrashedDocuments: vi.fn(), openPdf: vi.fn(),
}));
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("@/lib/api", async original => ({ ...await original<typeof import("@/lib/api")>(), ...mocks }));
vi.mock("@/lib/libraryApi", async original => ({
  ...await original<typeof import("@/lib/libraryApi")>(), getTrashedDocuments: mocks.getTrashedDocuments,
}));
vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: mocks.openPdf }));

import { ApiError } from "@/lib/apiError";
import type { Document as Doc } from "@/lib/types";

import { DocumentScreen } from "./DocumentScreen";
import { COURSE, DOC, ON_PAGE_TWO, openDocument, pagesOf } from "./documentTestKit";

const PDF = new Blob(["%PDF"], { type: "application/pdf" });
const show = (change: Partial<Doc>) => mocks.getDocuments.mockResolvedValue({ documents: [{ ...DOC, ...change }] });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.history.replaceState(null, "", "/library/d1");
  show({});
  mocks.getCourses.mockResolvedValue({ courses: [COURSE] });
  mocks.getTrashedDocuments.mockResolvedValue({ documents: [] });
  mocks.fetchDocumentOriginal.mockReset().mockResolvedValue(PDF);
  mocks.fetchDocumentPages.mockReset().mockResolvedValue(PDF);
  mocks.openPdf.mockReset().mockResolvedValue(pagesOf({ Determinants: ON_PAGE_TWO }));
});

describe("the page itself", () => {
  it("names the document, its facts and its ways out", async () => {
    await openDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Determinants Lecture 7");
    expect(screen.getByTestId("library-document-facts")).toHaveTextContent("MATH210 · Lecture Notes · 3 pages · Added Nov 5");
    expect(screen.getByTestId("library-document-original")).toHaveAttribute("href", expect.stringContaining("/doc/d1/original"));
    expect(screen.getByTestId("back-link")).toHaveAttribute("href", "/library");
    expect(screen.getByText("Why a zero determinant means no inverse.")).toBeInTheDocument();
  });

  it("says it is loading until the list arrives", () => {
    mocks.getDocuments.mockReturnValue(new Promise(() => {}));
    render(<DocumentScreen docId="d1" />);
    expect(screen.getByRole("status", { name: "Loading the document" })).toBeInTheDocument();
  });

  it("offers another try when the Library did not load", async () => {
    mocks.getDocuments.mockRejectedValueOnce(new TypeError("offline"));
    render(<DocumentScreen docId="d1" />);
    await userEvent.click(within(await screen.findByTestId("library-document-failed")).getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("library-document-facts")).toBeInTheDocument();
  });

  it("tells a document in the Trash from one that is not there", async () => {
    mocks.getDocuments.mockResolvedValue({ documents: [] });
    mocks.getTrashedDocuments.mockResolvedValue({ documents: [DOC] });
    const { unmount } = render(<DocumentScreen docId="d1" />);
    expect(await screen.findByTestId("library-document-trashed")).toHaveTextContent("Restore it");
    unmount();
    render(<DocumentScreen docId="nope" />);
    expect(await screen.findByTestId("library-document-unknown")).toHaveTextContent("not in your Library");
    expect(screen.getByRole("link", { name: "Go to the Library" })).toHaveAttribute("href", "/library");
  });
});

describe("the file's pages", () => {
  it("shows them in a column the keyboard can scroll, with a page jump", async () => {
    await openDocument();
    const column = await screen.findByRole("region", { name: "Pages of Determinants Lecture 7" });
    expect(column).toHaveAttribute("tabindex", "0");
    const page = screen.getByTestId("library-document-page");
    fireEvent.change(page, { target: { value: "99" } });
    fireEvent.submit(page);
    await waitFor(() => expect(page).toHaveValue("3"));
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    await waitFor(() => expect(page).toHaveValue("2"));
  });

  it("closes the file on the way out", async () => {
    const pdf = pagesOf({});
    mocks.openPdf.mockResolvedValue(pdf);
    const { unmount } = await openDocument();
    await screen.findByTestId("library-document-pages");
    unmount();
    expect(pdf.close).toHaveBeenCalled();
  });

  it("waits for a yes before a large file", async () => {
    show({ original_size: 61_000_000 });
    await openDocument();
    const ask = screen.getByTestId("library-document-ask");
    expect(ask).toHaveTextContent("This file is 61 MB");
    expect(mocks.fetchDocumentOriginal).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole("button", { name: "Show the pages" }));
    expect(screen.getByTestId("library-document-pane")).toHaveFocus();
    expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
  });

  it.each([
    ["did not arrive", () => mocks.fetchDocumentOriginal.mockRejectedValueOnce(new TypeError("offline")), "did not arrive"],
    ["is gone from the store", () => mocks.fetchDocumentOriginal.mockRejectedValueOnce(new ApiError("{}", 404)), "could not find the saved file"],
    ["cannot be opened", () => mocks.openPdf.mockRejectedValueOnce(new Error("password")), "damaged or locked"],
  ])("offers another try when the file %s", async (_name, fail, words) => {
    fail();
    await openDocument();
    const failed = await screen.findByTestId("library-document-failed");
    expect(failed).toHaveTextContent(words);
    await userEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
  });

  it("offers an Office file as a download, whatever its name says", async () => {
    show({ file_name: "Plan.docx" });
    const { unmount } = await openDocument();
    const office = screen.getByTestId("library-document-office");
    expect(within(office).getByRole("link")).toHaveAttribute("href", expect.stringContaining("/doc/d1/original"));
    expect(mocks.fetchDocumentOriginal).not.toHaveBeenCalled();
    unmount();

    show({ id: "d2", file_name: "Plan" });
    mocks.fetchDocumentOriginal.mockResolvedValue(new Blob(["x"], { type: "application/vnd.ms-powerpoint" }));
    render(<DocumentScreen docId="d2" />);
    expect(await screen.findByTestId("library-document-office")).toBeInTheDocument();
  });

  describe("an Office file the server can draw", () => {
    const deck = { file_name: "Plan.pptx", has_pages: true };

    it("shows its pages, downloads the file itself, and says what may differ", async () => {
      // The file's own size is not what is downloaded here, so nothing is asked.
      show({ ...deck, original_size: 61_000_000 });
      await openDocument();
      expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
      expect(mocks.fetchDocumentPages).toHaveBeenCalledWith("d1", expect.any(AbortSignal));
      expect(mocks.fetchDocumentOriginal).not.toHaveBeenCalled();
      const original = screen.getByTestId("library-document-original");
      expect(original).toHaveTextContent("Download original");
      expect(original).toHaveAttribute("href", expect.stringContaining("/doc/d1/original"));
      expect(screen.getByTestId("library-document-facts")).toHaveTextContent("Fonts may differ from the original");
    });

    it("offers the download when its pages cannot be made", async () => {
      show(deck);
      mocks.fetchDocumentPages.mockRejectedValue(new ApiError("{}", 404));
      await openDocument();
      expect(await screen.findByTestId("library-document-office")).toBeInTheDocument();
      expect(screen.getByTestId("library-document-facts")).not.toHaveTextContent("Fonts may differ");
    });

    it("offers another try when its pages did not arrive", async () => {
      show(deck);
      mocks.fetchDocumentPages.mockRejectedValueOnce(new ApiError("{}", 503));
      await openDocument();
      const failed = await screen.findByTestId("library-document-failed");
      await userEvent.click(within(failed).getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
    });

    it("says why it is slow the first time, and only then", async () => {
      show(deck);
      let arrive!: (file: Blob) => void;
      mocks.fetchDocumentPages.mockReturnValue(new Promise<Blob>(resolve => { arrive = resolve; }));
      await openDocument();
      expect(screen.queryByText(/Preparing the pages/)).toBeNull();
      expect(await screen.findByText(/Preparing the pages/, {}, { timeout: 4000 })).toBeInTheDocument();
      arrive(PDF);
      await waitFor(() => expect(screen.queryByText(/Preparing the pages/)).toBeNull());
    });
  });

  it.each([
    ["removed", { original_state: "removed" as const }, "no longer kept"],
    ["unavailable", { original_state: "unavailable" as const }, "does not have a file"],
    ["unavailable", { original_state: "unavailable" as const, course_id: null as unknown as string }, "not in a course"],
  ])("says why there are no pages: %s", async (state, change, words) => {
    show(change);
    await openDocument();
    expect(screen.getByTestId(`library-document-${state}`)).toHaveTextContent(words);
    expect(screen.queryByTestId("library-document-read-again")).toBeNull();
    expect(screen.queryByTestId("library-document-original")).toBeNull();
  });
});

describe("the concepts", () => {
  const rows = () => screen.getAllByTestId("library-document-concept");

  it("goes to the page that names a concept, and says so", async () => {
    await openDocument();
    const button = await screen.findByRole("button", { name: /Determinants.*Page 2/ });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Determinants is marked on page 2")).toHaveAttribute("role", "status");
    await waitFor(() => expect(screen.getByTestId("library-document-page")).toHaveValue("2"));
    expect(screen.getByRole("button", { name: "Page 2, names a concept" })).toBeInTheDocument();
  });

  it("says quietly when a name is not in the file, with no dead button", async () => {
    await openDocument();
    await waitFor(() => expect(rows()[1]).toHaveTextContent("Its exact name is not in the file."));
    expect(within(rows()[1]).queryByRole("button")).toBeNull();
  });

  it("explains a scan once, not on every concept", async () => {
    mocks.openPdf.mockResolvedValue(pagesOf({}));
    await openDocument();
    expect(await screen.findByTestId("library-document-no-words")).toHaveTextContent("If it is a scan");
    expect(screen.queryByText("Its exact name is not in the file.")).toBeNull();
  });

  it("says there are none yet", async () => {
    show({ concept_notes: null, summary: null });
    await openDocument();
    expect(screen.getByTestId("library-document-found")).toHaveTextContent("There is no summary yet.");
    expect(screen.getByTestId("library-document-found")).toHaveTextContent("No concepts yet. Read the file again");
  });
});

it("a link to read again asks once and leaves the address clean", async () => {
  const replace = vi.spyOn(navigation.useRouter(), "replace");
  await openDocument({ again: true });
  expect(await screen.findByTestId("library-document-confirm")).toHaveTextContent("Nothing is removed from your tree.");
  expect(replace).toHaveBeenCalledWith("/library/d1", { scroll: false });
  // The dialog hears Escape once the focus is in it.
  await waitFor(() => expect(screen.getByTestId("library-document-confirm-go")).toHaveFocus());
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByTestId("library-document-confirm")).toBeNull();
  await waitFor(() => expect(screen.getByTestId("library-document-read-again")).toHaveFocus());
});
