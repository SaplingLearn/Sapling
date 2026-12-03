// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirstLoginTour } from "./FirstLoginTour";
import { TourReplaySetting } from "./TourReplaySetting";
import { parseTour, queueProductTour, readTour, saveTour } from "./productTour";

const state = vi.hoisted(() => ({
  path: "/dashboard",
  query: "",
  userId: "u1",
  onboarded: true,
  flags: {} as Record<string, string>,
  ready: true,
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => state.path,
  useSearchParams: () => new URLSearchParams(state.query),
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: state.userId, userName: "Ada Lovelace", userReady: true, isAuthenticated: true, onboardingCompleted: state.onboarded }),
}));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: state.flags, ready: state.ready }),
}));

vi.mock("@/lib/api", () => ({ getCourses: async () => ({ courses: [{ course_code: "CS101" }] }) }));

function visibleTarget(element: HTMLElement | null, width = 96) {
  if (!element) return;
  const rect = new DOMRect(12, 12, width, 36);
  element.getBoundingClientRect = () => rect;
  element.getClientRects = () => Object.assign([rect], { item: (index: number) => index === 0 ? rect : null });
  element.scrollIntoView = vi.fn();
}

const pageAction = vi.fn();
const documentAction = vi.fn();

function view(calendarTarget?: "empty" | "courses" | "view" | "item-sample", sampleOpen = false) {
  return (
    <FirstLoginTour>
      <nav><a href="/calendar" ref={visibleTarget}>Calendar</a></nav>
      <main id="main-content">
        <section>
          {calendarTarget && (
            <div data-testid={`calendar-${calendarTarget}`} style={{ borderRadius: "999px" }} ref={element => visibleTarget(element, 280)}>
              {calendarTarget === "item-sample" && <button ref={visibleTarget}>Sample reading</button>}
            </div>
          )}
          {state.path === "/library" && <div data-testid="library-doc-tour-sample" ref={element => visibleTarget(element, 280)}>
            <button type="button" aria-haspopup="dialog" ref={visibleTarget} onClick={documentAction}>Document menu</button>
          </div>}
          {sampleOpen && <div data-testid="library-doc-menu" ref={visibleTarget}>Sample details</div>}
          <button type="button" onClick={pageAction}>Page action</button>
          {state.path === "/settings" && <TourReplaySetting />}
        </section>
      </main>
    </FirstLoginTour>
  );
}

beforeEach(() => {
  pageAction.mockClear();
  documentAction.mockClear();
  state.path = "/dashboard";
  state.userId = "u1";
  state.onboarded = true;
  state.flags = { first_login_tour: "on" };
  state.query = "";
  state.ready = true;
  state.replace.mockClear();
  window.localStorage.clear();
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1024);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("first login product tour", () => {
  it("starts only after account setup queues it, dims and locks the page, and resumes on reload", async () => {
    const result = render(view());
    expect(screen.queryByRole("dialog")).toBeNull();

    state.onboarded = false;
    result.rerender(view());
    act(() => queueProductTour("u1"));
    expect(screen.queryByRole("dialog")).toBeNull();

    state.onboarded = true;
    result.rerender(view());
    expect(await screen.findByRole("dialog", { name: "Welcome to Sapling, Ada" })).toBeTruthy();
    expect(state.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("product-tour-start"));
    expect(state.replace).toHaveBeenCalledWith("/library");
    expect(await screen.findByRole("dialog", { name: "Add your course materials" })).toBeTruthy();
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(true);
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);

    state.path = "/library";
    result.rerender(view());
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(parseTour(readTour("u1"))?.step).toBe("library-organize");
    result.unmount();

    render(view());
    const dialog = await screen.findByRole("dialog", { name: "Organize by course" });
    expect(await screen.findByText("Your courses include CS101.")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(parseTour(readTour("u1"))?.step).toBe("library-organize");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Add your course materials" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(parseTour(readTour("u1"))?.step).toBe("done");
    expect(state.replace).toHaveBeenLastCalledWith("/dashboard");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("unlocks only the featured Library control and keeps the coach beside its details", async () => {
    state.path = "/library";
    saveTour("u1", { step: "library-documents", returnTo: "/library" });
    const result = render(view());
    expect((await screen.findByRole("dialog")).getAttribute("aria-modal")).toBe("false");
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(false);
    const pageButton = screen.getByText("Page action");
    expect(pageButton.closest("[inert]")).toBeTruthy();
    fireEvent.click(pageButton);
    expect(pageAction).not.toHaveBeenCalled();
    const opener = screen.getByRole("button", { name: "Document menu" });
    expect(opener.closest("[inert]")).toBeNull();
    const sampleSpotlight = await screen.findByTestId("product-tour-spotlight");
    expect(sampleSpotlight.getAttribute("width")).toBe("288");
    expect(sampleSpotlight.getAttribute("rx")).toBe("4");
    expect(screen.getByTestId("product-tour-action-cue").getAttribute("width")).toBe("100");
    expect(screen.getByTestId("product-tour-action-cue").hasAttribute("stroke-dasharray")).toBe(false);
    fireEvent.click(opener);
    expect(documentAction).toHaveBeenCalledOnce();
    result.rerender(view(undefined, true));
    expect(screen.getByText("Sample details")).toBeVisible();
    const coach = screen.getByRole("dialog", { name: "Work with a document" });
    expect(coach).toBeVisible();
    const spotlight = await screen.findByTestId("product-tour-spotlight");
    await waitFor(() => expect(spotlight.getAttribute("width")).toBe("104"));
    expect(spotlight.getAttribute("height")).toBe("44");
    expect(screen.getByTestId("product-tour-retained-cutout").getAttribute("width")).toBe("288");
    expect(screen.getAllByTestId("product-tour-spotlight")).toHaveLength(1);
    expect(screen.queryByTestId("product-tour-action-cue")).toBeNull();
    fireEvent.click(within(coach).getByRole("button", { name: "Next" }));
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(true);
  });

  it.each([
    ["calendar-views", "view", false],
    ["calendar-events", "item-sample", true],
  ] as const)("frames the whole Calendar target as a rectangle on %s", async (step, target, hasCue) => {
    state.path = "/calendar";
    saveTour("u1", { step, returnTo: "/calendar" });
    render(view(target));
    const frame = await screen.findByTestId("product-tour-spotlight");
    expect(frame.getAttribute("rx")).toBe("4");
    expect(frame.getAttribute("width")).toBe("288");
    expect(Boolean(screen.queryByTestId("product-tour-action-cue"))).toBe(hasCue);
  });

  it("explains the missing course filter on an empty Calendar and updates when it appears", async () => {
    state.path = "/calendar";
    saveTour("u1", { step: "calendar-courses", returnTo: "/calendar" });
    const result = render(view("empty"));
    await screen.findByRole("heading", { name: "Course filters appear when you have calendar items" });
    result.rerender(view("courses"));
    await screen.findByRole("heading", { name: "Filter by course" });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Import syllabus dates" })).toBeTruthy();
  });

  it("moves between Library and Calendar, then returns to the onboarding destination", async () => {
    state.path = "/library";
    saveTour("u1", { step: "library-guides", returnTo: "/gradebook" });
    const result = render(view());
    await screen.findByRole("dialog");
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Find Calendar in the navigation" })).toBeTruthy();
    expect(screen.queryByText(/Step /)).toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(true);
    result.unmount();

    const resumed = render(view());
    await screen.findByRole("heading", { name: "Find Calendar in the navigation" });
    expect(state.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Open Calendar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.click(await screen.findByTestId("product-tour-navigation-target"));
    expect(state.replace).toHaveBeenLastCalledWith("/calendar");

    state.path = "/calendar";
    resumed.rerender(view());
    expect(screen.getByRole("heading", { name: "Choose a calendar view" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(state.replace).toHaveBeenLastCalledWith("/gradebook");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["connected=true", "calendar_error=access_denied"])("leaves the Calendar OAuth result (%s) for Calendar to handle", async query => {
    state.path = "/calendar";
    state.query = query;
    queueProductTour("u1");
    const result = render(view());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(false);

    vi.useFakeTimers();
    state.query = "";
    result.rerender(view());
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => vi.runOnlyPendingTimers());
    vi.useRealTimers();
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).not.toMatch(/google|connected/i);
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(state.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reopens a completed tour from Settings", async () => {
    state.path = "/settings";
    saveTour("u1", { step: "done" });
    render(view());
    fireEvent.click(screen.getByRole("button", { name: "Replay tour" }));
    const dialog = await screen.findByRole("dialog", { name: "Welcome to Sapling, Ada" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip for now" }));
    expect(state.replace).not.toHaveBeenCalled();
    expect(parseTour(readTour("u1"))?.step).toBe("done");
  });

  it("leaves Gradebook usable for Gradescope and allows an explicit replay there", async () => {
    state.path = "/gradebook";
    queueProductTour("u1");
    render(view());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
    act(() => saveTour("u1", { step: "intro" }));
    fireEvent.click(await screen.findByTestId("product-tour-intro-skip"));
    expect(state.replace).not.toHaveBeenCalled();
  });

  it("leaves navigation and the app unlocked while the kill switch is off", () => {
    state.flags = {};
    saveTour("u1", { step: "library-upload", returnTo: "/calendar" });
    render(view());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
    expect(document.getElementById("main-content")?.parentElement?.hasAttribute("inert")).toBe(false);
  });

  it("skips hidden destinations and does not share a tour between accounts", async () => {
    state.flags = { first_login_tour: "on", hide_library: "on" };
    queueProductTour("u1");
    const result = render(view());
    await screen.findByRole("dialog");
    expect(within(screen.getByRole("dialog")).getAllByRole("button").map(button => button.textContent)).toEqual(["Start tour", "Skip for now"]);
    fireEvent.click(screen.getByTestId("product-tour-start"));
    expect(state.replace).toHaveBeenLastCalledWith("/calendar");
    state.userId = "u2";
    result.rerender(view());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(readTour("u2")).toBe("");
  });
});
