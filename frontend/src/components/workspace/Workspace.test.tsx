// @vitest-environment jsdom
/**
 * The Library's tabs through their own controls, over stand-in pages. The rules
 * for order and closing are in workspaceModel.test.ts.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  documents: [] as { id: string; file_name: string }[], saved: true, width: 1440, mounts: 0,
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
    refreshing: false, error: null, reload: vi.fn(),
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
vi.mock("../original/OriginalView", async () => {
  const usePane = await usePanes();
  return {
    OriginalView: function Original({ documentId }: { documentId: string }) {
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
        return workspace?.handle(tabId!, { saved: async () => env.saved, write: () => {} });
      }, [workspace, tabId, documentId]);
      return <textarea aria-label={`editor ${documentId} ${create ? "write" : ""}`} />;
    },
  };
});

import { ToastProvider } from "../ToastProvider";
import { Workspace } from "./Workspace";
import { readTabs, TABS_PREFIX, writeTabs } from "./workspaceMemory";
import { MAX_TABS, putBeside, start, tabFor, type Tab } from "./workspaceModel";

const KEY = `${TABS_PREFIX}u1`;
const names = () => screen.getAllByRole("tab").map(tab => tab.textContent);
const front = () => screen.getByRole("tab", { selected: true }).textContent;
const alt = (code: string, over = {}) => fireEvent.keyDown(document.body, { code, altKey: true, ...over });

const remember = (tabs: Tab[], scrolls = {}) => writeTabs("u1", start(tabs, tabs[0]), scrolls);

async function open(path = "/library", ...docs: string[]) {
  window.history.replaceState(null, "", path);
  if (docs.length) remember(docs.map(d => tabFor(d, "original")));
  const view = render(<React.StrictMode><ToastProvider><Workspace userId="u1" /></ToastProvider></React.StrictMode>);
  await act(async () => { await new Promise(done => setTimeout(done)); });
  return view;
}

beforeEach(() => {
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

describe("two side by side", () => {
  const pane = (tab: string) => screen.getByTestId(`workspace-pane-${tab}`);
  const shown = (tab: string) => !pane(tab).hasAttribute("inert");
  const choose = (tab: string, item: string) => {
    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tab}`));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  };
  /** Press a tab and hold it at a place. Tabs are 200 wide; all else is the page. */
  const hold = (tab: string, x: number, y: number) => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box(this: Element) {
      const at = [...document.querySelectorAll("[data-tab]")].indexOf(this);
      return at < 0 ? new DOMRect(0, 40, 1000, 600) : new DOMRect(at * 200, 0, 200, 40);
    });
    fireEvent.pointerDown(screen.getByTestId(`workspace-tab-${tab}`), { button: 0, clientX: 100, clientY: 20 });
    fireEvent.pointerMove(window, { clientX: x, clientY: y });
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it("shows where a tab held over the page will go, and puts it there", async () => {
    await open("/library/a", "a", "b");
    hold("original:b", 900, 300);
    expect(screen.getByTestId("workspace-drop").dataset.side).toBe("right");
    fireEvent.pointerMove(window, { clientX: 100, clientY: 300 });
    expect(screen.getByTestId("workspace-drop").dataset.side).toBe("left");
    fireEvent.pointerUp(window);
    expect(screen.queryByTestId("workspace-drop")).toBeNull();
    expect(names()).toEqual(["Doc b", "Doc a"]);
    expect([shown("original:a"), shown("original:b")]).toEqual([true, true]);
    expect(window.location.pathname).toBe("/library/b");
  });

  it("leaves everything as it was on Escape, or back in the row", async () => {
    await open("/library/a", "a", "b");
    hold("original:b", 900, 300);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
    hold("original:b", 900, 300);
    fireEvent.pointerMove(window, { clientX: 100, clientY: 20 });
    expect(screen.queryByTestId("workspace-drop")).toBeNull();
    fireEvent.pointerUp(window);
    expect(names()).toEqual(["Doc a", "Doc b"]);
    expect(screen.queryByTestId("workspace-divider")).toBeNull();
  });

  it("follows the side that is clicked, without a step for Back", async () => {
    await open("/library/a", "a", "b");
    choose("original:b", "Show on Right Side");
    expect(front()).toBe("Doc b");
    const before = window.history.length;
    fireEvent.pointerDown(screen.getByText("count a 0"));
    expect(front()).toBe("Doc a");
    expect(pane("original:a").contains(document.activeElement)).toBe(true);
    act(() => screen.getByText("count b 0").focus());
    expect(front()).toBe("Doc b");
    expect(window.location.pathname).toBe("/library/b");
    expect(window.history.length).toBe(before);
    expect(env.mounts, "no page was loaded again").toBe(4);
  });

  it("comes and goes as one, and parts from the menu", async () => {
    await open("/library/a", "a", "b", "c");
    choose("original:b", "Show on Right Side");
    fireEvent.click(screen.getByTestId("workspace-tab-original:c"));
    expect([shown("original:a"), shown("original:b")]).toEqual([false, false]);
    fireEvent.click(screen.getByTestId("workspace-tab-original:a"));
    expect([shown("original:a"), shown("original:b")]).toEqual([true, true]);
    choose("original:a", "Separate Tabs");
    expect([shown("original:a"), shown("original:b")]).toEqual([true, false]);
  });

  it("is resized with the keyboard, and is there after a reload", async () => {
    const { unmount } = await open("/library/a", "a", "b");
    choose("original:b", "Show on Right Side");
    const divider = screen.getByRole("separator", { name: "Resize the two sides" });
    fireEvent.keyDown(divider, { key: "ArrowRight", shiftKey: true });
    expect(divider.getAttribute("aria-valuenow")).toBe("60");
    unmount();
    await open("/library/b");
    expect(screen.getByRole("separator", { name: "Resize the two sides" }).getAttribute("aria-valuenow")).toBe("60");
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize the two sides" }), { key: "Enter" });
    expect(screen.getByRole("separator", { name: "Resize the two sides" }).getAttribute("aria-valuenow")).toBe("50");
  });

  it("is two ordinary tabs where the window is too narrow", async () => {
    remember([tabFor("a", "original"), tabFor("b", "original")]);
    const w = putBeside(start([tabFor("a", "original"), tabFor("b", "original")], tabFor("a", "original")), "original:a", "left");
    writeTabs("u1", w, {});
    env.width = 900;
    await open("/library/a");
    expect([shown("original:a"), screen.queryByTestId("workspace-divider")]).toEqual([true, null]);
    expect(names()).toEqual(["Doc a", "Doc b"]);
    hold("original:b", 900, 300);
    expect(screen.queryByTestId("workspace-drop")).toBeNull();
    fireEvent.pointerUp(window);
    fireEvent.contextMenu(screen.getByTestId("workspace-tab-original:b"));
    expect(screen.queryByRole("menuitem", { name: "Show on Right Side" })).toBeNull();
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
    expect(readTabs("u1")).toEqual({ tabs: [tabFor("a", "notes")], pairs: [], scrolls: { "notes:a": 0.12346 } });
    localStorage.setItem(KEY, "{nope");
    expect(readTabs("u1").tabs).toEqual([]);
    localStorage.setItem(KEY, '[1,{"d":"a","v":"x"},{"d":"a","v":"o"},{"d":"a","v":"o"}]');
    expect(readTabs("u1").tabs).toEqual([tabFor("a", "original")]);
  });
});
