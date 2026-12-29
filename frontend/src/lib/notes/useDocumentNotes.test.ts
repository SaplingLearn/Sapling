// @vitest-environment jsdom
/**
 * Saving notes that may be open in two windows (Library workspace): each save
 * builds on the one before, and a refused one holds the page until the student
 * has picked a version.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/apiError";

const flag = vi.hoisted(() => ({ value: "on" }));
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => flag.value }));
vi.mock("@/lib/notesApi", () => ({
  getDocumentNotes: vi.fn(), saveDocumentNotes: vi.fn(), resolveDocumentNotes: vi.fn(),
  regenerateDocumentNotes: vi.fn(), restoreDocumentNotes: vi.fn(),
}));

import { getDocumentNotes, resolveDocumentNotes, saveDocumentNotes } from "@/lib/notesApi";
import { useDocumentNotes } from "./useDocumentNotes";

const at = (updated_at: string, over = {}) => ({
  document_id: "d1", user_id: "u1", title: "T", content: "<p>stored</p>", final: false,
  created_at: "", updated_at, ...over,
});
const refusal = () => new ApiError(
  409, "changed", { body: { detail: { code: "notes_changed", message: "changed" } } },
);
const sent = () => vi.mocked(saveDocumentNotes).mock.calls.map(call => call[2]);

let page = "";
async function open(first = at("v1")) {
  vi.mocked(getDocumentNotes).mockResolvedValue(first as never);
  const { result, unmount } = renderHook(() => useDocumentNotes({
    documentId: "d1", userId: "u1", ready: true,
    read: () => page, write: html => { page = html; },
  }));
  await waitFor(() => expect(result.current.loading).toBe(false));
  return { result, unmount };
}
const type = (result: { current: ReturnType<typeof useDocumentNotes> }, html: string) =>
  act(async () => { page = html; result.current.touch(); });

beforeEach(() => {
  flag.value = "on";
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("saving in the workspace", () => {
  it("names the version it started from, then the one its last save made", async () => {
    vi.mocked(saveDocumentNotes).mockResolvedValueOnce(at("v2") as never).mockResolvedValue(at("v3") as never);
    const { result } = await open();
    await type(result, "<p>1</p>");
    await act(() => result.current.flush());
    await type(result, "<p>2</p>");
    await act(() => result.current.flush());
    expect(sent()).toMatchObject([
      { base_version: "v1", content: "<p>1</p>" }, { base_version: "v2", content: "<p>2</p>" },
    ]);
  });

  it("sends one at a time, and is not saved until the last one is", async () => {
    let land = (_: unknown) => {};
    vi.mocked(saveDocumentNotes)
      .mockReturnValueOnce(new Promise(done => { land = done; }) as never)
      .mockResolvedValue(at("v3") as never);
    const { result } = await open();
    await type(result, "<p>1</p>");
    act(() => { void result.current.flush(); });
    await type(result, "<p>2</p>");
    let saved: Promise<boolean>;
    act(() => { void result.current.flush(); saved = result.current.saved(); });
    expect(sent()).toHaveLength(1);
    await act(async () => { land(at("v2")); expect(await saved).toBe(true); });
    expect(sent()[1]).toMatchObject({ base_version: "v2", content: "<p>2</p>" });
  });

  it("does not wait, or refuse its own page, when the window closes mid-save", async () => {
    vi.mocked(saveDocumentNotes).mockReturnValueOnce(new Promise(() => {}) as never)
      .mockResolvedValue(at("v3") as never);
    const { result } = await open();
    await type(result, "<p>1</p>");
    act(() => { void result.current.flush(); });
    await type(result, "<p>2</p>");
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(sent()[1]).toEqual({ content: "<p>2</p>" });
  });

  it("starts from nothing on a document with no notes", async () => {
    vi.mocked(saveDocumentNotes).mockResolvedValue(at("v1") as never);
    const { result } = await open(at("", { exists: false, content: "" }));
    act(() => result.current.writeOwn());
    await act(() => result.current.flush());
    expect(sent()[0]).toMatchObject({ base_version: null });
  });

  it("names no version outside the workspace", async () => {
    flag.value = "off";
    vi.mocked(saveDocumentNotes).mockResolvedValue(at("v2") as never);
    const { result } = await open();
    await type(result, "<p>1</p>");
    await act(() => result.current.flush());
    expect(sent()[0]).toEqual({ content: "<p>1</p>" });
  });
});

describe("a refused save", () => {
  async function refused() {
    vi.mocked(saveDocumentNotes).mockRejectedValueOnce(refusal());
    const opened = await open();
    await type(opened.result, "<p>mine</p>");
    await act(() => opened.result.current.flush());
    return opened.result;
  }

  it("stops saving, keeps what is typed and says so", async () => {
    const result = await refused();
    expect(result.current).toMatchObject({ conflict: true, saveState: "Not saved" });
    await type(result, "<p>mine, more</p>");
    await act(async () => { expect(await result.current.saved()).toBe(false); });
    expect(sent()).toHaveLength(1);
    expect(page).toBe("<p>mine, more</p>");
  });

  it.each([["mine", "<p>mine</p>"], ["newer", "<p>newer</p>"]] as const)(
    "keeps %s, and saves on from there", async (keep, shown) => {
      const result = await refused();
      vi.mocked(resolveDocumentNotes).mockResolvedValue(at("v9", { content: shown, has_earlier: true }) as never);
      await act(async () => { expect(await result.current.resolve(keep)).toBeNull(); });
      expect(resolveDocumentNotes).toHaveBeenCalledWith("d1", "u1", { keep, title: "T", content: "<p>mine</p>" });
      expect(page).toBe(shown);
      expect(result.current).toMatchObject({ conflict: false, saveState: "Saved", hasEarlier: true });
      vi.mocked(saveDocumentNotes).mockResolvedValue(at("v10") as never);
      await type(result, "<p>on</p>");
      await act(() => result.current.flush());
      expect(sent().at(-1)).toMatchObject({ base_version: "v9" });
    });

  it("changes nothing when the choice cannot be stored", async () => {
    const result = await refused();
    vi.mocked(resolveDocumentNotes).mockRejectedValue(new Error("down"));
    await act(async () => { expect(await result.current.resolve("newer")).toMatch(/not changed/); });
    expect(page).toBe("<p>mine</p>");
    expect(result.current.conflict).toBe(true);
  });
});
