// @vitest-environment jsdom
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let flag = "on";
let path = "/library";
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => flag }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push }) }));

import { TourHost } from "./TourHost";
import { tourKey, parseTourMemory, PENDING_TTL_MS, queueTour, queueWelcome } from "./tourStore";
import { DISABLED_MS } from "./TourOverlay";

const memory = () => parseTourMemory(window.localStorage.getItem(tourKey("u1")));

/** jsdom lays nothing out: give every element a place on a 1280×800 screen. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const top = 100;
    return { x: 200, y: top, left: 200, top, width: 120, height: 36, right: 320, bottom: top + 36, toJSON: () => ({}) } as DOMRect;
  });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
}

function Library() {
  const [menu, setMenu] = useState(false);
  return (
    <div>
      <button data-testid="library-upload" onClick={() => setMenu(true)}>Upload</button>
      {menu && <button data-testid="library-upload-documents">Upload Documents</button>}
    </div>
  );
}

beforeEach(() => {
  flag = "on";
  path = "/library";
  push.mockReset();
  window.localStorage.clear();
  layOut();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TourHost", () => {
  it("points at the queued page's first control, then follows the student's press", async () => {
    render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file"));

    const card = await screen.findByTestId("tour-card");
    expect(card.textContent).toContain("Add your first file");
    expect(screen.getByTestId("tour-beacon")).toBeTruthy();
    // The control has the keyboard, described by the card.
    const upload = screen.getByTestId("library-upload");
    await waitFor(() => expect(document.activeElement).toBe(upload));
    expect(upload.getAttribute("aria-describedby")).toBeTruthy();
    expect(memory().pending).toBeNull();

    fireEvent.click(upload);
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Choose a file"));
    expect(screen.getByTestId("tour").getAttribute("data-phase")).toBe("shown");
    expect(upload.hasAttribute("aria-describedby")).toBe(false);
  });

  it("goes back to Upload when the student backs out of the menu", async () => {
    function Page() {
      const [menu, setMenu] = useState(false);
      return (
        <div>
          <button data-testid="library-upload" onClick={() => setMenu(true)}>Upload</button>
          {menu && <button data-testid="library-upload-documents" onClick={() => setMenu(false)}>Upload Documents</button>}
          {menu && <button onClick={() => setMenu(false)}>Close menu</button>}
        </div>
      );
    }
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(<><Page /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Add your first file"));
    fireEvent.click(screen.getByTestId("library-upload"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Choose a file"));
    // The menu closes without a file: the tour is back on Upload, not lost.
    fireEvent.click(screen.getByText("Close menu"));
    await waitFor(() => expect(screen.getByTestId("tour").getAttribute("data-tour-step")).toBe("upload"), { timeout: 6_000 });
    await waitFor(() => expect(screen.getByTestId("tour").getAttribute("data-phase")).toBe("shown"));
  }, 10_000);

  it("waits while the file picker is open, however long, instead of going back", async () => {
    const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await screen.findByTestId("tour-card");
    fireEvent.click(screen.getByTestId("library-upload"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Choose a file"));
    // The picker opens: the page loses focus, and the menu item is gone.
    focused.mockReturnValue(false);
    fireEvent.click(screen.getByTestId("library-upload-documents"));
    // Looking for the course step's dialog, which comes after the picker.
    await waitFor(() => expect(screen.getByTestId("tour").getAttribute("data-phase")).toBe("seeking"));
    await new Promise(r => setTimeout(r, 3_000));
    const tour = screen.getByTestId("tour");
    expect(tour.getAttribute("data-phase")).toBe("seeking");
    expect(tour.getAttribute("data-tour-step")).not.toBe("upload");
  }, 10_000);

  it("keeps Tab inside the card and the spotlight", async () => {
    path = "/dashboard";
    render(
      <>
        <button>Behind the dim</button>
        <section data-testid="dashboard-getting-started">
          <ol>
            <li data-testid="dashboard-getting-started-step-file" data-state="next">
              <button data-testid="dashboard-getting-started-go">Go to Library</button>
            </li>
          </ol>
        </section>
        <TourHost />
      </>,
    );
    act(() => queueWelcome("u1"));
    const card = await screen.findByTestId("tour-card");
    await waitFor(() => expect(document.activeElement).toBe(card));
    // The welcome: its two buttons, round and round.
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("tour-next"));
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("tour-skip"));
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("tour-next"));
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByTestId("tour-skip"));
    expect(screen.getByText("Behind the dim")).not.toBe(document.activeElement);
  });

  it("ends on Escape", async () => {
    render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await screen.findByTestId("tour-card");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("tour")).toBeNull());
  });

  it("explains with Next, and Skip ends the tour", async () => {
    path = "/dashboard";
    render(
      <>
        <section data-testid="dashboard-getting-started">
          <ol>
            <li data-testid="dashboard-getting-started-step-file" data-state="next">
              Add your first file
              <button data-testid="dashboard-getting-started-go">Go to Library</button>
            </li>
          </ol>
        </section>
        <TourHost />
      </>,
    );
    act(() => queueWelcome("u1"));
    const card = await screen.findByTestId("tour-card");
    expect(card.textContent).toContain("Welcome to Sapling");
    expect(screen.getByTestId("tour").hasAttribute("data-center")).toBe(true);
    expect(screen.getByTestId("tour-next").textContent).toBe("Show me around");
    expect(screen.getByTestId("tour-skip").textContent).toBe("Not now");
    expect(screen.queryByTestId("tour-beacon")).toBeNull();
    // The card takes the keyboard (read out, Enter moves on): no ring on a button the student didn't reach.
    await waitFor(() => expect(document.activeElement).toBe(card));
    expect(memory().welcomeSeen).toBe(true);

    fireEvent.click(screen.getByTestId("tour-next"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Your first steps"));
    expect(screen.getByTestId("tour").hasAttribute("data-center")).toBe(false);
    fireEvent.keyDown(screen.getByTestId("tour-card"), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Press “Go to Library”"));
    expect(screen.getByTestId("tour-beacon")).toBeTruthy();
    // The row is framed; the keyboard goes to its button.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("dashboard-getting-started-go")));

    fireEvent.click(screen.getByTestId("tour-skip"));
    await waitFor(() => expect(screen.queryByTestId("tour")).toBeNull());
  });

  it("waits behind a dialog the student has to answer first", async () => {
    function Page() {
      const [notice, setNotice] = useState(true);
      return (
        <>
          <button data-testid="library-upload">Upload</button>
          {notice && (
            <div role="dialog" aria-modal="true">
              <button onClick={() => setNotice(false)}>I understand</button>
            </div>
          )}
        </>
      );
    }
    render(<><Page /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await new Promise(r => setTimeout(r, 300));
    expect(screen.queryByTestId("tour")).toBeNull();
    fireEvent.click(screen.getByText("I understand"));
    expect(await screen.findByTestId("tour-card")).toBeTruthy();
  });

  it("waits for the page to start its tour, and ends it when the student leaves", async () => {
    path = "/dashboard";
    const { rerender } = render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await new Promise(r => setTimeout(r, 200));
    expect(screen.queryByTestId("tour")).toBeNull();
    expect(memory().pending?.id).toBe("file");

    path = "/library";
    rerender(<><Library /><TourHost /></>);
    await screen.findByTestId("tour-card");

    path = "/learn";
    rerender(<><Library /><TourHost /></>);
    await waitFor(() => expect(screen.queryByTestId("tour")).toBeNull());
  });

  it("steps aside while a menu the student opened is over the page, and comes back on the same step", async () => {
    function Page() {
      const [menu, setMenu] = useState(false);
      return (
        <>
          <button data-testid="library-upload">Upload</button>
          <button onClick={() => setMenu(true)}>Sort</button>
          {menu && (
            <div role="menu">
              <button role="menuitem" onClick={() => setMenu(false)}>Newest</button>
            </div>
          )}
        </>
      );
    }
    render(<><Page /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await screen.findByTestId("tour-card");
    const tour = screen.getByTestId("tour");
    expect(tour.hasAttribute("data-paused")).toBe(false);

    fireEvent.click(screen.getByText("Sort"));
    await waitFor(() => expect(tour.hasAttribute("data-paused")).toBe(true));
    expect((screen.getByTestId("tour-card") as HTMLElement).inert).toBe(true);

    fireEvent.click(screen.getByText("Newest"));
    await waitFor(() => expect(tour.hasAttribute("data-paused")).toBe(false));
    expect(tour.getAttribute("data-tour-step")).toBe("upload");
  });

  it("meets a student who is already ahead at the step they reached", async () => {
    render(
      <>
        <button data-testid="library-upload">Upload</button>
        <div role="menu">
          <button role="menuitem" data-testid="library-upload-documents">Upload Documents</button>
        </div>
        <TourHost />
      </>,
    );
    act(() => queueTour("u1", "file"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Choose a file"));
    expect(screen.getByTestId("tour").getAttribute("data-tour-step")).toBe("documents");
  });

  it("waits a moment for a page's preferred variant before settling for another", async () => {
    path = "/learn";
    function Learn() {
      const [course, setCourse] = useState(false);
      React.useEffect(() => {
        const t = setTimeout(() => setCourse(true), 300);
        return () => clearTimeout(t);
      }, []);
      return (
        <div data-testid="chat-home-box">
          <textarea aria-label="Message" />
          {course && <button data-testid="chat-home-box-course">ENG150</button>}
        </div>
      );
    }
    render(<><Learn /><TourHost /></>);
    act(() => queueTour("u1", "tutor"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Pick a course"), { timeout: 3_000 });
  });

  it("drops a tour asked for long ago", async () => {
    render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file", Date.now() - PENDING_TTL_MS - 1));
    await new Promise(r => setTimeout(r, 300));
    expect(screen.queryByTestId("tour")).toBeNull();
  });

  it("leaves a tour another tab asked for to that tab", async () => {
    render(<><Library /><TourHost /></>);
    act(() => {
      window.localStorage.setItem(tourKey("u1"), JSON.stringify({ welcomeSeen: true, pending: { id: "file", at: Date.now(), tab: "another-tab" } }));
      window.dispatchEvent(new StorageEvent("storage", { key: tourKey("u1") }));
    });
    await new Promise(r => setTimeout(r, 300));
    expect(screen.queryByTestId("tour")).toBeNull();
    expect(memory().pending?.id).toBe("file");
  });

  it("gives up on a control the student can't use yet, instead of waiting unseen", async () => {
    const page = (disabled: boolean) => <><button data-testid="library-upload" disabled={disabled}>Upload</button><TourHost /></>;
    const { rerender } = render(page(true));
    act(() => queueTour("u1", "file"));
    await new Promise(r => setTimeout(r, DISABLED_MS + 800));
    expect(screen.queryByTestId("tour-card")).toBeNull();
    // Over: a control usable later doesn't bring it back.
    rerender(page(false));
    await new Promise(r => setTimeout(r, 600));
    expect(screen.queryByTestId("tour-card")).toBeNull();
  }, DISABLED_MS + 5_000);

  it("ends the welcome when the student closes the card it is about", async () => {
    path = "/dashboard";
    function Dashboard() {
      const [open, setOpen] = useState(true);
      return open ? (
        <section data-testid="dashboard-getting-started">
          <button onClick={() => setOpen(false)}>Close getting started</button>
          <ol>
            <li data-testid="dashboard-getting-started-step-file" data-state="next">
              <button data-testid="dashboard-getting-started-go">Go to Library</button>
            </li>
          </ol>
        </section>
      ) : null;
    }
    render(<><Dashboard /><TourHost /></>);
    act(() => queueWelcome("u1"));
    fireEvent.click(await screen.findByTestId("tour-next"));
    await waitFor(() => expect(screen.getByTestId("tour-card").textContent).toContain("Your first steps"));
    fireEvent.click(screen.getByText("Close getting started"));
    await waitFor(() => expect(screen.queryByTestId("tour")).toBeNull(), { timeout: 3_000 });
  });

  it("hands the keyboard back to the dialog the tour ended in", async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button data-testid="library-upload" onClick={() => setOpen(true)}>Upload</button>
          {open && (
            <div role="dialog" aria-modal="true" data-testid="library-upload-where">
              <div role="radiogroup">
                <button role="radio" aria-checked="false">ENG150</button>
              </div>
              <button data-testid="library-upload-confirm" disabled>Add to Library</button>
            </div>
          )}
        </>
      );
    }
    render(<><main id="main-content" tabIndex={-1} /><Page /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    fireEvent.click(await screen.findByTestId("library-upload"));
    // The dialog opened straight away (no menu, no picker): the tour catches up to its course step.
    await waitFor(() => expect(screen.getByTestId("tour").getAttribute("data-tour-step")).toBe("course"), { timeout: 5_000 });
    // A mouse press on Skip gives it the keyboard first, as a browser does.
    screen.getByTestId("tour-skip").focus();
    fireEvent.click(screen.getByTestId("tour-skip"));
    await waitFor(() => expect(screen.queryByTestId("tour")).toBeNull());
    expect(screen.getByTestId("library-upload-where").contains(document.activeElement)).toBe(true);
  });

  it("does nothing with the flag off", async () => {
    flag = "off";
    render(<><Library /><TourHost /></>);
    act(() => queueTour("u1", "file"));
    await new Promise(r => setTimeout(r, 300));
    expect(screen.queryByTestId("tour")).toBeNull();
  });
});
