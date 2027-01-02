// @vitest-environment jsdom
/**
 * The Library's tabs through their own controls, over stand-in pages. The rules
 * for order and closing are in workspaceModel.test.ts.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  documents: [] as { id: string; file_name: string }[], saved: true, width: 1440, mounts: 0, reload: vi.fn(),
}));

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  for (const name of ["pushState", "replaceState"] as const) {
    const real = window.history[name].bind(window.history);
    window.history[name] = (...args) => { real(...args); listeners.forEach(run => run()); };
  }
  const subscribe = (run: () => void) => { listeners.add(run); return () => { listeners.delete(run); }; };
  return {
    usePathname: () => useSyncExternalStore(subscribe, () => window.location.pathname),
    useRouter: () => ({ push: vi.fn() }),
  };
});
vi.mock("next/dynamic", async () => {
  const { lazy, Suspense, createElement } = await import("react");
  return {
    default: (load: () => Promise<React.ComponentType>) => {
      const Page = lazy(async () => ({ default: await load() }));
      return (props: object) => createElement(Suspense, null, createElement(Page, props));
    },
  };
});
vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: (under = 768) => under > env.width }));
vi.mock("@/lib/screenReads", () => ({ reads: { documents: () => "documents", courses: () => "courses" } }));
vi.mock("@/lib/readCache", () => ({
  useRead: (key: string) => ({
    data: key === "documents" ? { documents: env.documents } : { courses: [] },
    refreshing: false, error: null, reload: env.reload,
  }),
}));

async function usePanes() { return (await import("./WorkspaceContext")).usePane; }
vi.mock("../library/Library", async () => {
  const usePane = await usePanes();
  return {
    Library: function Library() {
      const { workspace } = usePane();
      return <button onClick={() => workspace?.open("b", "original")}>open b</button>;
    },
  };
});
vi.mock("../library/document/DocumentScreen", async () => {
  const usePane = await usePanes();
  return {
    DocumentScreen: function Original({ docId: documentId }: { docId: string }) {
      const { workspace } = usePane();
      const [n, setN] = React.useState(0);
      React.useEffect(() => { env.mounts += 1; }, []);
      return (
        <div>
          <button onClick={() => setN(n + 1)}>{`count ${documentId} ${n}`}</button>
          <button onClick={() => workspace?.open(documentId, "notes", { write: true })}>{`notes of ${documentId}`}</button>
        </div>
      );
    },
  };
});
vi.mock("../notes/Notes", async () => {
  const usePane = await usePanes();
  return {
    Notes: function Notes({ documentId, create }: { documentId: string; create: boolean }) {
      const { workspace, tabId } = usePane();
      React.useEffect(() => {
        workspace?.report(tabId!, { name: `Notes ${documentId}`, unsaved: !env.saved, failed: !env.saved });
        return workspace?.handle(tabId!, { saved: async () => env.saved, start: () => {} });
      }, [workspace, tabId, documentId]);
      return (
        <>
          <textarea aria-label={`editor ${documentId} ${create ? "write" : ""}`} />
          <button onClick={() => workspace?.reportNotes(documentId, "none")}>no notes</button>
          <button onClick={() => workspace?.reportNotes(documentId, "ready")}>notes made</button>
        </>
      );
    },
  };
});

import { ToastProvider } from "../ToastProvider";
import { Workspace } from "./Workspace";
import { readTabs, TABS_PREFIX, writeTabs } from "./workspaceMemory";
import { MAX_TABS, split, start, tabFor, type Tab } from "./workspaceModel";

const KEY = `${TABS_PREFIX}u1`;
const names = () => screen.getAllByRole("tab").map(tab => tab.textContent);
const front = () => screen.getByRole("tab", { selected: true }).textContent;
const alt = (code: string, over = {}) => fireEvent.keyDown(document.body, { code, altKey: true, ...over });

const last = (tabs: Tab[]) => start([{ id: 1, col: 0, tabs, active: tabs.at(-1)!.id }]);
const remember = (tabs: Tab[], scrolls = {}) => writeTabs("u1", last(tabs), scrolls);

async function open(path = "/library", ...docs: string[]) {
  window.history.replaceState(null, "", path);
  if (docs.length) remember(docs.map(d => tabFor(d, "original")));
  const view = render(<React.StrictMode><ToastProvider><Workspace userId="u1" /></ToastProvider></React.StrictMode>);
  await act(async () => { await new Promise(done => setTimeout(done)); });
  return view;
}

beforeEach(() => {
  env.reload.mockClear();
  Object.assign(env, {
    saved: true, width: 1440, mounts: 0,
    documents: ["a", "b", "c", "d", "e", "f", "g"].map(id => ({
      id, file_name: `Doc ${id}`, has_original: true, created_at: `2026-11-0${id.charCodeAt(0) - 96}T00:00:00Z`,
    })),
  });
  localStorage.clear();
});
afterEach(cleanup);

describe("opening and switching", () => {
  it("turns the Library's tab into the document picked in it", async () => {
    await open();
    fireEvent.click(screen.getByText("open b"));
    expect(names()).toEqual(["Doc b"]);
    expect(front()).toBe("Doc b");
    expect(window.location.pathname).toBe("/library/b");
  });

  it("opens a new Library tab each time, each its own, and Back goes between them", async () => {
    await open("/library");
    fireEvent.click(screen.getByText("open b"));
    alt("KeyT");
    alt("KeyT");
    expect(names()).toEqual(["Doc b", "Library", "Library"]);
    const chosen = () => screen.getAllByRole("tab").findIndex(tab => tab.ariaSelected === "true"
      || tab.getAttribute("aria-selected") === "true");
    expect(chosen()).toBe(2);
    await act(async () => { window.history.back(); await new Promise(done => setTimeout(done, 50)); });
    expect(chosen()).toBe(1);
    expect(names()).toHaveLength(3);
  });

  it("brings the Library up with the plus, and goes to a document already open", async () => {
    await open("/library/a", "a", "b");
    fireEvent.click(screen.getByTestId("workspace-add"));
    expect(names()).toEqual(["Doc a", "Doc b", "Library"]);
    expect(window.location.pathname).toBe("/library");
    expect(front()).toBe("Library");
    fireEvent.click(screen.getByText("open b"));
    expect(names()).toEqual(["Doc a", "Doc b"]);
    expect(front()).toBe("Doc b");
  });

  it("keeps a page as it was left, out of reach until it is back", async () => {
    await open("/library/a", "a", "b");
    fireEvent.click(await screen.findByText("count a 0"));
    alt("Digit2");
    expect(front()).toBe("Doc b");
    expect(screen.getByTestId("workspace-pane-original:a").hasAttribute("inert")).toBe(true);
    alt("Digit1");
    expect(screen.getByText("count a 1")).toBeTruthy();
    expect(screen.getByTestId("workspace-pane-original:a").hasAttribute("inert")).toBe(false);
  });

  it("goes Back to a document though the address had not been told of yet", async () => {
    await open("/library/a", "a");
    fireEvent.click(screen.getByTestId("workspace-add"));
    expect(front()).toBe("Library");
    // The mocked router hears nothing of Back, as the real one does late.
    await act(async () => { window.history.back(); await new Promise(done => setTimeout(done, 50)); });
    expect(front()).toBe("Doc a");
  });

  it("asks for the notes once, in a tab beside the original", async () => {
    await open("/library/a", "a", "b");
    fireEvent.click(await screen.findByText("notes of a"));
    expect(await screen.findByLabelText("editor a write")).toBeTruthy();
    await waitFor(() => expect(names()).toEqual(["Doc a", "Notes a notes", "Doc b"]));
  });

  it("reads the documents again when notes are made, once, and not while drawing", async () => {
    await open("/library/a/notes");
    fireEvent.click(screen.getByRole("button", { name: "no notes" }));
    expect(env.reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "notes made" }));
    fireEvent.click(screen.getByRole("button", { name: "notes made" }));
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("ignores the keys while a character is being typed with AltGr", async () => {
    await open("/library", "a");
    alt("Digit1", { ctrlKey: true });
    expect(front()).toBe("Library");
  });

  it("stops at the limit and says why", async () => {
    await open("/library/x0", ...Array.from({ length: MAX_TABS }, (_, i) => `x${i}`));
    fireEvent.click(screen.getByTestId("workspace-add"));
    expect(names()).toHaveLength(MAX_TABS);
    expect(await screen.findByText(/Close one to open another/)).toBeTruthy();
  });
});

describe("the row from the keyboard", () => {
  it("is one stop, moves with the arrows and closes with Delete", async () => {
    await open("/library/a", "a", "b");
    expect(screen.getAllByRole("tab").filter(tab => tab.tabIndex === 0)).toHaveLength(1);
    const tab = () => document.activeElement as HTMLElement;
    screen.getByRole("tab", { name: "Doc a" }).focus();
    fireEvent.keyDown(tab(), { key: "ArrowRight" });
    expect(front()).toBe("Doc b");
    expect(tab().textContent).toBe("Doc b");
    fireEvent.keyDown(tab(), { key: "Delete" });
    expect(names()).toEqual(["Doc a"]);
    expect(tab().textContent).toBe("Doc a");
  });

  it("moves, closes the others and reopens from the menu", async () => {
    await open("/library/a", "a", "b", "c");
    const choose = (id: string, item: string) => {
      fireEvent.contextMenu(screen.getByTestId(`workspace-tab-original:${id}`));
      fireEvent.click(screen.getByRole("menuitem", { name: item }));
    };
    choose("a", "Move Right");
    expect(names()).toEqual(["Doc b", "Doc a", "Doc c"]);
    choose("a", "Close Others");
    expect(names()).toEqual(["Doc a"]);
    choose("a", "Reopen Closed Tab");
    expect(names()).toHaveLength(2);
  });
});

describe("closing", () => {
  it("goes to the next tab without leaving the closed one behind Back", async () => {
    await open("/library/a", "a", "b");
    const before = window.history.length;
    alt("KeyW");
    expect(names()).toEqual(["Doc b"]);
    expect(window.location.pathname).toBe("/library/b");
    expect(window.history.length).toBe(before);
    alt("KeyW");
    expect(names()).toEqual(["Library"]);
    alt("KeyW");
    expect(names()).toEqual(["Library"]);
  });

  it("asks before closing notes that could not be saved", async () => {
    env.saved = false;
    await open("/library/a/notes");
    await waitFor(() => expect(names()).toEqual(["Notes a notes! (not saved)"]));
    alt("KeyW");
    fireEvent.click(await screen.findByTestId("workspace-keep-open"));
    expect(names()).toEqual(["Notes a notes! (not saved)"]);
    alt("KeyW");
    fireEvent.click(await screen.findByTestId("workspace-close-anyway"));
    expect(names()).toEqual(["Library"]);
  });
});

describe("windows", () => {
  const pane = (tab: string) => screen.getByTestId(`workspace-pane-${tab}`);
  const shown = (tab: string) => !pane(tab).hasAttribute("inert");
  const tab = (id: string) => screen.getByTestId(`workspace-tab-original:${id}`);
  /** Each window's row. */
  const rows = () => screen.getAllByRole("tablist").map(list => [...list.querySelectorAll('[role="tab"]')]
    .map(el => el.textContent!.replace("Doc ", "") + (el.getAttribute("aria-selected") === "true" ? "!" : "")).join(" "));
  const choose = (id: string, item: string) => {
    fireEvent.contextMenu(tab(id));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  };
  /** The page is 1000 by 600, a row 36 high, a tab 100 wide; all windows equal. */
  const place = () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box(this: Element) {
      const bar = this.closest<HTMLElement>("[data-window]");
      if (!bar) return new DOMRect(0, 0, 1000, 600);
      const name = bar.querySelector('[role="tablist"]')!.getAttribute("aria-label")!;
      const [x, y] = [/right/.test(name) ? 500 : 0, /bottom/.test(name) ? 300 : 0];
      const at = [...bar.querySelectorAll("[data-tab]")].indexOf(this);
      return at < 0 ? new DOMRect(x, y, /left|right/.test(name) ? 500 : 1000, 36) : new DOMRect(x + at * 100, y, 100, 36);
    });
  };
  /** Press a tab and hold it at a place. */
  const hold = (id: string, x: number, y: number) => {
    place();
    fireEvent.pointerDown(tab(id), { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(window, { clientX: x, clientY: y });
  };
  const drop = () => fireEvent.pointerUp(window);
  const landing = () => screen.queryByTestId("workspace-drop")?.dataset;
  afterEach(() => { vi.restoreAllMocks(); });

  it("shows where a tab held over the page will go, and makes it a window there", async () => {
    await open("/library/a", "a", "b");
    hold("b", 900, 300);
    expect(landing()).toMatchObject({ in: "edge", edge: "right" });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 300 });
    expect(landing()).toMatchObject({ in: "edge", edge: "left" });
    drop();
    expect(landing()).toBeUndefined();
    expect(rows()).toEqual(["b!", "a!"]);
    expect([shown("original:a"), shown("original:b")]).toEqual([true, true]);
    expect(window.location.pathname).toBe("/library/b");
  });

  it("leaves everything as it was on Escape, or back in the row", async () => {
    await open("/library/a", "a", "b");
    hold("b", 900, 300);
    fireEvent.keyDown(window, { key: "Escape" });
    drop();
    hold("b", 900, 300);
    fireEvent.pointerMove(window, { clientX: 60, clientY: 20 });
    expect(landing()).toBeUndefined();
    drop();
    expect(rows()).toHaveLength(1);
  });

  it("takes a tab to a place in the other window's row, or onto its page", async () => {
    await open("/library/a", "a", "b", "c");
    choose("c", "New Window on the Right");
    expect(rows()).toEqual(["a! b", "c!"]);
    hold("b", 520, 20);
    expect(landing()).toMatchObject({ in: "row", at: "1" });
    drop();
    expect(rows()).toEqual(["a!", "b! c"]);
    hold("c", 250, 300);
    expect(landing()).toMatchObject({ in: "page", at: "0" });
    drop();
    expect(rows()).toEqual(["a c!", "b!"]);
    // The last one of a window takes the window with it.
    hold("b", 250, 300);
    drop();
    expect(rows()).toEqual(["a c b!"]);
    expect(env.mounts, "no page was loaded again").toBe(6);
  });

  it("makes four, a quarter of the page each, and no more", async () => {
    await open("/library/a", "a", "b", "c", "d", "e");
    hold("b", 900, 300);
    drop();
    // At the bottom of its own window, then of the other.
    hold("c", 250, 560);
    expect(landing()).toMatchObject({ in: "edge", edge: "bottom", at: "0" });
    drop();
    hold("d", 750, 560);
    expect(landing()).toMatchObject({ in: "edge", edge: "bottom", at: "2" });
    drop();
    expect(rows()).toEqual(["a! e", "c!", "b!", "d!"]);
    expect(screen.getAllByRole("tablist").map(list => list.getAttribute("aria-label"))).toEqual(
      ["top left", "bottom left", "top right", "bottom right"].map(name => `Open documents, ${name} window`));
    expect(["a", "b", "c", "d"].map(d => shown(`original:${d}`))).toEqual([true, true, true, true]);
    expect(screen.getAllByRole("separator")).toHaveLength(3);
    // At its own window's edge there is nowhere to go; on another's it joins it.
    hold("e", 250, 290);
    expect(landing()).toBeUndefined();
    fireEvent.pointerMove(window, { clientX: 750, clientY: 590 });
    expect(landing()).toMatchObject({ in: "page", at: "3" });
    drop();
    expect(rows()).toEqual(["a!", "c!", "b!", "d e!"]);
    choose("e", "Move to Top Left Window");
    expect(rows()).toEqual(["a e!", "c!", "b!", "d!"]);
    fireEvent.contextMenu(tab("e"));
    expect(screen.queryByRole("menuitem", { name: /New Window/ })).toBeNull();
  });

  it("keeps a selection, and Ctrl+A, to the window it is in", async () => {
    await open("/library/a", "a", "b");
    choose("b", "New Window on the Right");
    const [left, right] = [pane("original:a"), pane("original:b")];
    fireEvent.pointerDown(right);
    expect([left, right].map(el => el.hasAttribute("data-held"))).toEqual([true, false]);
    fireEvent.pointerUp(window);
    expect(left).not.toHaveAttribute("data-held");

    fireEvent.keyDown(right, { key: "a", ctrlKey: true });
    const selected = window.getSelection()!;
    expect([selected.anchorNode, selected.focusNode]).toEqual([right, right]);
    // In a text, Ctrl+A is the text's own.
    const text = right.appendChild(document.createElement("textarea"));
    expect(fireEvent.keyDown(text, { key: "a", ctrlKey: true })).toBe(true);
    text.remove();
  });

  it("puts windows above and below from the menu, and remembers them", async () => {
    const { unmount } = await open("/library/a", "a", "b", "c");
    choose("b", "New Window on the Right");
    choose("c", "New Window Below");
    expect(rows()).toEqual(["a!", "c!", "b!"]);
    const divider = () => screen.getByRole("separator", { name: "Resize the top and bottom windows on the left" });
    fireEvent.keyDown(divider(), { key: "ArrowDown", shiftKey: true });
    expect(divider().getAttribute("aria-valuenow")).toBe("60");
    unmount();
    await open("/library/c");
    expect(rows()).toEqual(["a!", "c!", "b!"]);
    expect(divider().getAttribute("aria-valuenow")).toBe("60");
  });

  it("has a plus in each window, for a tab there", async () => {
    await open("/library/a", "a", "b");
    choose("b", "New Window on the Right");
    fireEvent.click(screen.getByRole("button", { name: "New tab, left window" }));
    expect(rows()).toEqual(["a Library!", "b!"]);
    fireEvent.click(screen.getByRole("button", { name: "New tab, right window" }));
    expect(rows()).toEqual(["a Library!", "b Library!"]);
    alt("KeyW");
    expect(rows()).toEqual(["a Library!", "b!"]);
    alt("KeyW");
    expect(rows()).toEqual(["a Library!"]);
  });

  it("follows the window that is clicked, without a step for Back", async () => {
    await open("/library/a", "a", "b");
    choose("b", "New Window on the Right");
    const before = window.history.length;
    fireEvent.pointerDown(screen.getByText("count a 0"));
    expect(window.location.pathname).toBe("/library/a");
    expect(pane("original:a").contains(document.activeElement)).toBe(true);
    act(() => screen.getByText("count b 0").focus());
    expect(window.location.pathname).toBe("/library/b");
    fireEvent.click(tab("a"));
    expect(window.location.pathname).toBe("/library/a");
    expect(window.history.length).toBe(before);
    expect(env.mounts, "no page was loaded again").toBe(4);
  });

  it("changes tabs in one window and leaves the other alone", async () => {
    await open("/library/a", "a", "b", "c");
    choose("c", "New Window on the Right");
    fireEvent.click(tab("b"));
    expect(rows()).toEqual(["a b!", "c!"]);
    expect(["a", "b", "c"].map(d => shown(`original:${d}`))).toEqual([false, true, true]);
    alt("Digit1");
    expect(rows()).toEqual(["a! b", "c!"]);
    choose("c", "Merge Windows");
    expect(rows()).toEqual(["a! b c"]);
  });

  it("is resized with the keyboard, and is there after a reload", async () => {
    const divider = () => screen.getByRole("separator", { name: "Resize the left and right windows" });
    const { unmount } = await open("/library/a", "a", "b", "c");
    choose("b", "New Window on the Right");
    fireEvent.keyDown(divider(), { key: "ArrowRight", shiftKey: true });
    expect(divider().getAttribute("aria-valuenow")).toBe("60");
    unmount();
    await open("/library/b");
    expect(rows()).toEqual(["a! c", "b!"]);
    expect(divider().getAttribute("aria-valuenow")).toBe("60");
    fireEvent.keyDown(divider(), { key: "Enter" });
    expect(divider().getAttribute("aria-valuenow")).toBe("50");
  });

  it("is one window where the browser's is too narrow, with all the tabs", async () => {
    writeTabs("u1", split(last([tabFor("a", "original"), tabFor("b", "original")]), "original:a", "left"), {});
    env.width = 900;
    await open("/library/a");
    expect([shown("original:a"), screen.queryByRole("separator")]).toEqual([true, null]);
    expect(rows()).toEqual(["a! b"]);
    fireEvent.click(tab("b"));
    expect([shown("original:a"), shown("original:b")]).toEqual([false, true]);
    hold("b", 900, 300);
    expect(landing()).toBeUndefined();
    drop();
    fireEvent.contextMenu(tab("b"));
    expect(screen.queryByRole("menuitem", { name: /Window/ })).toBeNull();
  });
});

describe("a phone", () => {
  it("has no tab row", async () => {
    env.width = 400;
    await open("/library/a", "a");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(await screen.findByText("count a 0")).toBeTruthy();
  });
});

describe("memory", () => {
  it("brings the tabs back in order, and stores no names", async () => {
    const { unmount } = await open("/library/b", "a", "b");
    unmount();
    expect(localStorage.getItem(KEY)).not.toContain("Doc");
    await open("/library");
    expect(names()).toEqual(["Doc a", "Doc b", "Library"]);
  });

  it("keeps the place in a page, and survives what it cannot read", () => {
    remember([tabFor("a", "notes")], { "notes:a": 0.123456789 });
    expect(readTabs("u1")).toEqual({
      windows: [{ id: 1, col: 0, tabs: [tabFor("a", "notes")], active: "notes:a" }], share: 0.5, rows: [0.5, 0.5], scrolls: { "notes:a": 0.12346 },
    });
    localStorage.setItem(KEY, "{nope");
    expect(readTabs("u1").windows).toEqual([]);
    localStorage.setItem(KEY, '[1,{"d":"a","v":"x"},{"d":"a","v":"o"},{"d":"a","v":"o"}]');
    expect(readTabs("u1").windows.map(win => win.tabs)).toEqual([[tabFor("a", "original")]]);
  });
});
