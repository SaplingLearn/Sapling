// @vitest-environment jsdom
/**
 * Component tests for SideNav — the authenticated app-shell rail.
 *
 * These lock the structural + accessibility invariants the rail's spacing
 * pass is allowed to move within, not the exact pixel values:
 *   1. Every destination renders, grouped under its 4 section labels
 *   2. Nav rows never drop below the 36px interactive floor — in BOTH the
 *      expanded and collapsed states (the whole point of the density pass)
 *   3. The single foot rule sits ABOVE the account controls, and the profile block
 *      carries no rule of its own
 *   4. Active is marked (weight + brand color), inactive is not
 *   5. Collapsed swaps section labels for separator rules and keeps the
 *      expand/collapse affordances and their aria-labels
 *   6. The rail floats: a fixed 64px slot, opened over the page from the
 *      toggle, closed by Escape, a press outside or a navigation
 *
 * Module mocks mirror TopNav.test.tsx: next/navigation, next/link, useUser,
 * and the presentational Avatar/Icon are stubbed so the tests can drive route
 * + collapse state without standing up real context or the SVG sprite.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, within, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/dashboard"),
}));

const mockUser = {
  userName: "Andres",
  avatarUrl: null as string | null,
  isAdmin: false,
  isAuthenticated: true,
};

vi.mock("@/context/UserContext", () => ({
  useUser: () => mockUser,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentPropsWithoutRef<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("./Avatar", () => ({
  Avatar: ({ name }: { name: string }) => <span data-testid="avatar">{name}</span>,
}));
vi.mock("./Icon", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));
vi.mock("./ReportIssueFlow", () => ({
  ReportIssueFlow: ({ onClose }: { onClose: () => void }) => (
    <div role="dialog" aria-label="Report an issue"><button onClick={onClose}>Close</button></div>
  ),
}));

import { SideNav, SIDE_NAV_EXPANDED, SIDE_NAV_COLLAPSED, HOVER_OPEN_MS, HOVER_CLOSE_MS } from "./SideNav";
import { usePathname } from "next/navigation";
import { twStyle } from "@/test-utils/twStyle";

const mockedUsePathname = vi.mocked(usePathname);

/** The rail renders closed (the 64px icon rail); `collapsed = false` opens
 *  it from its toggle, the only way it widens. */
function renderRail(collapsed = false) {
  act(() => {
    render(<SideNav />);
  });
  if (!collapsed) act(() => screen.getByRole("button", { name: "Expand sidebar" }).click());
  return document.querySelector("[data-app-sidenav]") as HTMLElement;
}

/** Every nav row is an <a> inside the rail. The logo is the one <a> that is
 *  not a nav row (it keeps its aria-label in both states, so filter on that
 *  rather than on text — the wordmark is dropped when collapsed). */
// Destination rows only: the logo and the account block (the Settings button
// in the footer) are links too, but neither is a nav row.
const isNavRow = (a: Element) =>
  a.getAttribute("aria-label") !== "Sapling — home" &&
  a.getAttribute("data-testid") !== "nav-link-settings";

function navRows(rail: HTMLElement): HTMLElement[] {
  return Array.from(rail.querySelectorAll("a")).filter(isNavRow) as HTMLElement[];
}

beforeEach(() => {
  mockedUsePathname.mockReturnValue("/dashboard");
  mockUser.isAdmin = false;
  mockUser.isAuthenticated = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SideNav — structure", () => {
  it("exposes the two shell widths ShellFrame lays out against", () => {
    expect(SIDE_NAV_EXPANDED).toBe(200);
    expect(SIDE_NAV_COLLAPSED).toBe(64);
  });

  it("keeps the data-app-sidenav hook the pre-hydration mobile guard keys on", () => {
    const rail = renderRail();
    expect(rail).toBeTruthy();
    expect(rail.getAttribute("aria-label")).toBe("Primary");
    expect(rail.getAttribute("role")).toBe("navigation");
  });

  it("renders the 4 section labels and every destination", () => {
    renderRail();
    for (const label of ["Learn", "Organize", "Community", "Tools"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    for (const item of ["Dashboard", "Tutor", "Study", "Library", "Calendar", "Social", "Achievements", "Grades", "Notetaker", "Course Planner"]) {
      expect(screen.getByText(item)).toBeTruthy();
    }
    expect(screen.queryByRole("link", { name: "Quiz" })).toBeNull();
    // Admin is gated on the flag.
    expect(screen.queryByText("Admin")).toBeNull();
  });
});

describe("SideNav — interactive row height floor", () => {
  // 44px is the WCAG comfort target; 36px is the floor this dense desktop
  // rail is allowed to sit at. A future tightening pass must not cross it.
  const MIN_HIT_TARGET = 36;

  /**
   * The smallest height a row can ever resolve to.
   *
   * The rail's rows are sized `clamp(36px, 4.3vh, 38px)` so they hold their
   * pitch on a tall window and give it up on a short one. jsdom does no
   * viewport maths, so the style is read back as that literal string, and a
   * bare `parseFloat` on it is NaN — which fails this check for the wrong
   * reason while a genuine regression below the floor would fail it for the
   * right one, indistinguishably.
   *
   * A clamp's first argument IS its floor, so that is what gets asserted.
   * This deliberately reads the smallest possible value rather than the one a
   * particular viewport would produce: the invariant is that no window, however
   * short, can push a row under 36px.
   */
  function smallestHeight(minHeight: string): number {
    const clamped = minHeight.match(/^\s*clamp\(\s*([\d.]+)px/);
    return parseFloat(clamped ? clamped[1] : minHeight || "0");
  }

  it("keeps every expanded nav row at or above the 36px floor", () => {
    const rail = renderRail(false);
    const rows = navRows(rail);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const min = smallestHeight(twStyle(row).minHeight);
      // Guards the helper itself: an unparseable value must fail loudly here
      // rather than slip through as a NaN comparison below.
      expect(Number.isFinite(min)).toBe(true);
      expect(min).toBeGreaterThanOrEqual(MIN_HIT_TARGET);
    }
  });

  it("keeps every collapsed nav row at or above the 36px floor", () => {
    const rail = renderRail(true);
    for (const row of navRows(rail)) {
      const min = smallestHeight(twStyle(row).minHeight);
      expect(Number.isFinite(min)).toBe(true);
      expect(min).toBeGreaterThanOrEqual(MIN_HIT_TARGET);
    }
  });
});

describe("SideNav — the logo", () => {
  const symbolOf = (rail: HTMLElement) =>
    rail.querySelector<HTMLElement>("[data-sidenav-symbol]")!;

  it("shows the wordmark wide and the Sapling symbol narrow, both as a live home link", () => {
    let rail = renderRail(false);
    let home = screen.getByRole("link", { name: "Sapling — home" });
    // The way back out of the app: the landing, with the `?home=1` the
    // middleware needs to leave a signed-in visitor there.
    expect(home.getAttribute("href")).toBe("/?home=1");
    expect(symbolOf(rail)).toHaveTwStyle({ opacity: "0" });
    cleanup();
    rail = renderRail(true);
    home = screen.getByRole("link", { name: "Sapling — home" });
    expect(symbolOf(rail)).toHaveTwStyle({ opacity: "1" });
    expect(home.contains(symbolOf(rail))).toBe(true);
    // Reachable in the narrow rail too: it is the only logo left on screen.
    expect(home.getAttribute("tabindex")).toBeNull();
    expect(twStyle(home).pointerEvents).toBe("");
  });
});

describe("SideNav — the account footer", () => {
  const footerOf = (rail: HTMLElement) =>
    rail.querySelector<HTMLElement>("[data-sidenav-footer]")!;

  it("makes the whole account block the Settings button", () => {
    const rail = renderRail();
    const settings = screen.getByRole("link", { name: "Settings" });
    expect(settings.getAttribute("href")).toBe("/settings");
    expect(footerOf(rail).contains(settings)).toBe(true);
    // The avatar is inside the link, not beside it.
    expect(settings.contains(screen.getByTestId("avatar"))).toBe(true);
  });

  it("opens the account footer with one full-width rule", () => {
    const rail = renderRail();
    const footer = footerOf(rail);
    expect(footer).toHaveTwStyle({ borderTop: "1px solid var(--border)" });

    // The profile block (the one holding the avatar) owns no rule of its own.
    let node: HTMLElement | null = screen.getByTestId("avatar").closest("div");
    while (node && node !== footer) {
      expect(twStyle(node).borderTopWidth).toBe("");
      node = node.parentElement;
    }
    expect(node).toBe(footer);
  });

  it("keeps Admin below the same single rule when the user is an admin", () => {
    mockUser.isAdmin = true;
    const rail = renderRail();
    const admin = screen.getByText("Admin").closest("a")!;
    // Collapse opens the footer; Admin follows it, under the same rule.
    expect(footerOf(rail).firstElementChild?.nextElementSibling).toBe(admin);
    expect(admin.parentElement).toBe(footerOf(rail));
  });

  it("puts the collapse toggle just under the footer rule in both widths", () => {
    let rail = renderRail(false);
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(footerOf(rail).firstElementChild).toBe(collapse);
    // Wide rail: a labelled row. Narrow rail: the chevron alone (the label
    // stays mounted so it can fade, but is invisible and aria-hidden).
    const collapseLabel = within(collapse).getByText("Collapse");
    expect(collapseLabel).toHaveTwStyle({ opacity: "1" });
    cleanup();
    rail = renderRail(true);
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(footerOf(rail).firstElementChild).toBe(expand);
    expect(within(expand).getByText("Collapse")).toHaveTwStyle({ opacity: "0" });
  });

  it("puts Report, a bug icon, directly above the profile block, Admin or not", () => {
    for (const admin of [false, true]) {
      mockUser.isAdmin = admin;
      const rail = renderRail(true);
      const report = screen.getByTestId("nav-report-issue");
      expect(report.parentElement).toBe(footerOf(rail));
      expect(report.nextElementSibling?.contains(screen.getByRole("link", { name: "Settings" }))).toBe(true);
      expect(report.getAttribute("aria-label")).toBe("Report an issue");
      expect(report.getAttribute("title")).toBe("Report an issue");
      expect(within(report).getByTestId("icon-bug")).toBeTruthy();
      // Built like Collapse: same row geometry and colours.
      const collapse = screen.getByRole("button", { name: "Expand sidebar" });
      expect(report.className).toBe(collapse.className);
      expect(report.getAttribute("style")).toBe(collapse.getAttribute("style"));
      cleanup();
    }
  });

  it("labels Report in the wide rail and drops the tooltip there", () => {
    renderRail(false);
    const report = screen.getByTestId("nav-report-issue");
    expect(within(report).getByText("Report an issue")).toHaveTwStyle({ opacity: "1" });
    expect(report.getAttribute("title")).toBeNull();
  });

  it("opens the report dialog outside the rail, and closes it", () => {
    const rail = renderRail(true);
    act(() => screen.getByTestId("nav-report-issue").click());
    const dialog = screen.getByRole("dialog", { name: "Report an issue" });
    expect(document.body.contains(dialog)).toBe(true);
    expect(rail.contains(dialog)).toBe(false);
    act(() => screen.getByRole("button", { name: "Close" }).click());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("pins the footer and scrolls only the destinations, scrollbar hidden", () => {
    const rail = renderRail();
    expect(rail).toHaveTwStyle({ overflow: "hidden" });
    const scroller = rail.querySelector<HTMLElement>("[data-sidenav-scroll]")!;
    expect(scroller).toHaveTwStyle({ overflowY: "auto" });
    expect(twStyle(scroller).cssText || "").toMatch(/scrollbar-width:\s*none/);
    expect(scroller.contains(screen.getByText("Tutor"))).toBe(true);
    expect(scroller.contains(footerOf(rail))).toBe(false);
  });
});

describe("SideNav — active vs inactive", () => {
  it("marks Study active while a quiz is open", () => {
    mockedUsePathname.mockReturnValue("/quiz");
    renderRail();
    const study = screen.getByText("Study").closest("a")!;
    const tutor = screen.getByText("Tutor").closest("a")!;

    // The selected row is a plain neutral fill in the ink scale; an unselected one
    // has no background at all. Asserting the TOKEN rather than a computed
    // colour keeps this honest if the scale is retuned.
    expect(twStyle(study).cssText || "").toMatch(/font-weight:\s*600/);
    expect(twStyle(study).cssText || "").toMatch(/--bg-soft/);
    expect(twStyle(tutor).cssText || "").toMatch(/font-weight:\s*400/);
    expect(twStyle(tutor).cssText || "").not.toMatch(/--bg-soft/);
  });

  it.each(["/flashcards", "/flashcards/deck-1", "/study/guide"])(
    "marks Study active on %s, a Study page",
    (path) => {
      mockedUsePathname.mockReturnValue(path);
      renderRail();
      const study = screen.getByText("Study").closest("a")!;
      expect(twStyle(study).cssText || "").toMatch(/font-weight:\s*600/);
      expect(twStyle(study).cssText || "").toMatch(/--bg-soft/);
    },
  );

  it("treats / and /dashboard/... as the Dashboard route", () => {
    mockedUsePathname.mockReturnValue("/");
    renderRail();
    const dashboard = screen.getByText("Dashboard").closest("a")!;
    expect(twStyle(dashboard).cssText || "").toMatch(/font-weight:\s*600/);
  });
});

describe("SideNav — collapsed state", () => {
  it("centres rows by padding, never justify-content, so the move can tween", () => {
    const rows = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-app-sidenav] a[href^='/']"))
        .filter(isNavRow);
    renderRail(false);
    for (const r of rows()) {
      expect(twStyle(r).justifyContent).toBe("");
      expect(r).toHaveTwStyle({ marginLeft: "0px" });
      expect(r).toHaveTwStyle({ paddingLeft: "12px" });
      expect(twStyle(r).transition).toMatch(/padding/);
    }
    cleanup();
    renderRail(true);
    // 64px rail − 2×6px padding = 52px; a 15px icon centred → 18.5px.
    for (const r of rows()) {
      expect(twStyle(r).justifyContent).toBe("");
      expect(r).toHaveTwStyle({ marginLeft: "0px" });
      expect(r).toHaveTwStyle({ paddingLeft: "18.5px" });
    }
  });

  it("drops the section labels for separator rules and keeps the expand affordance", () => {
    const rail = renderRail(true);

    // Labels stay mounted so the collapse can fade them, but in the narrow
    // rail they are invisible and hidden from assistive tech...
    for (const label of ["Learn", "Tools"]) {
      const el = screen.getByText(label);
      expect(el).toHaveTwStyle({ opacity: "0" });
      expect(el.closest("[aria-hidden='true']")).toBeTruthy();
    }
    // ...and a hairline shows at each of the 3 group boundaries instead; the
    // footer keeps its own border-top rule in the narrow state too.
    const rules = Array.from(rail.querySelectorAll<HTMLElement>("[data-sidenav-group-rule]"));
    expect(rules).toHaveLength(3);
    for (const r of rules) expect(r).toHaveTwStyle({ opacity: "1" });
    expect(rail.querySelector<HTMLElement>("[data-sidenav-footer]")!).toHaveTwStyle({ borderTop: "1px solid var(--border)" });

    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Collapse sidebar" })).toBeNull();
    // Each row still carries its label as an accessible name.
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
  });

  it("shows the collapse affordance when expanded", () => {
    renderRail(false);
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Expand sidebar" })).toBeNull();
  });
});

describe("SideNav — floating over the page", () => {
  function renderFloating() {
    const view = render(<SideNav />);
    return { ...view, rail: document.querySelector("[data-app-sidenav]") as HTMLElement };
  }
  const toggle = (name: "Expand sidebar" | "Collapse sidebar") => screen.getByRole("button", { name });

  it("is the rail in a fixed 64px slot", () => {
    const { rail } = renderFloating();
    const slot = document.querySelector("[data-sidenav-slot]") as HTMLElement;
    expect(slot.contains(rail)).toBe(true);
    expect(twStyle(slot).width).toBe("64px");
    expect(rail.getAttribute("data-floating")).toBe("closed");
    expect(rail.style.width).toBe(`${SIDE_NAV_COLLAPSED}px`);
    expect(twStyle(rail).position).toBe("absolute");
    expect(toggle("Expand sidebar").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens over the page from the toggle", () => {
    const { rail } = renderFloating();
    act(() => toggle("Expand sidebar").click());
    expect(rail.getAttribute("data-floating")).toBe("open");
    expect(rail.style.width).toBe(`${SIDE_NAV_EXPANDED}px`);
    // the slot keeps its width: the page beside it never moves
    expect(twStyle(document.querySelector("[data-sidenav-slot]") as HTMLElement).width).toBe("64px");
    expect(toggle("Collapse sidebar").getAttribute("aria-expanded")).toBe("true");
    act(() => toggle("Collapse sidebar").click());
    expect(rail.getAttribute("data-floating")).toBe("closed");
  });

  it("Escape closes it and keeps the event from whatever is behind it", () => {
    const { rail } = renderFloating();
    act(() => toggle("Expand sidebar").click());
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    act(() => { toggle("Collapse sidebar").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    document.removeEventListener("keydown", behind);
    expect(rail.getAttribute("data-floating")).toBe("closed");
    expect(behind).not.toHaveBeenCalled();
  });

  it("a press outside the nav closes it; a press inside does not", () => {
    const { rail } = renderFloating();
    act(() => toggle("Expand sidebar").click());
    act(() => { rail.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(rail.getAttribute("data-floating")).toBe("open");
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(rail.getAttribute("data-floating")).toBe("closed");
  });

  it("navigating closes it", () => {
    const { rail, rerender } = renderFloating();
    act(() => toggle("Expand sidebar").click());
    expect(rail.getAttribute("data-floating")).toBe("open");
    mockedUsePathname.mockReturnValue("/study");
    rerender(<SideNav />);
    expect(rail.getAttribute("data-floating")).toBe("closed");
  });

  it("coming back to the path it was opened on does not reopen it", () => {
    const { rail, rerender } = renderFloating();
    act(() => toggle("Expand sidebar").click());
    mockedUsePathname.mockReturnValue("/study");
    rerender(<SideNav />);
    expect(rail.getAttribute("data-floating")).toBe("closed");
    mockedUsePathname.mockReturnValue("/dashboard");
    rerender(<SideNav />);
    expect(rail.getAttribute("data-floating")).toBe("closed");
  });

  it("Escape closes it with focus outside the nav too, unless something above the page took the key", () => {
    const { rail } = renderFloating();
    const press = (init: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init });
      return e;
    };
    // a menu or a select's list handled it first: the nav stays open
    act(() => toggle("Expand sidebar").click());
    const taken = press();
    taken.preventDefault();
    act(() => { document.body.dispatchEvent(taken); });
    expect(rail.getAttribute("data-floating")).toBe("open");
    // a modal dialog is open: its Escape, not the nav's
    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    act(() => { document.body.dispatchEvent(press()); });
    expect(rail.getAttribute("data-floating")).toBe("open");
    modal.remove();
    // otherwise Escape from the page closes it
    act(() => { document.body.dispatchEvent(press()); });
    expect(rail.getAttribute("data-floating")).toBe("closed");
  });
});

describe("SideNav — opens on hover", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function renderRailOnly() {
    render(<SideNav />);
    return document.querySelector("[data-app-sidenav]") as HTMLElement;
  }
  const state = (rail: HTMLElement) => rail.getAttribute("data-floating");
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const enter = (rail: HTMLElement, pointerType = "mouse") => act(() => { fireEvent.pointerEnter(rail, { pointerType }); });
  const leave = (rail: HTMLElement, pointerType = "mouse") => act(() => { fireEvent.pointerLeave(rail, { pointerType }); });

  it("a pointer resting on the rail opens it; leaving closes it after a grace", () => {
    const rail = renderRailOnly();
    enter(rail);
    wait(HOVER_OPEN_MS - 1);
    expect(state(rail)).toBe("closed");
    wait(1);
    expect(state(rail)).toBe("open");
    expect(rail.style.width).toBe(`${SIDE_NAV_EXPANDED}px`);
    // the slot keeps its width: the page beside it never moves
    expect(twStyle(document.querySelector("[data-sidenav-slot]") as HTMLElement).width).toBe("64px");
    leave(rail);
    wait(HOVER_CLOSE_MS - 1);
    expect(state(rail)).toBe("open");
    wait(1);
    expect(state(rail)).toBe("closed");
  });

  it("a pointer passing over does not open it, and coming back within the grace keeps it open", () => {
    const rail = renderRailOnly();
    enter(rail);
    wait(HOVER_OPEN_MS / 2);
    leave(rail);
    wait(HOVER_OPEN_MS * 2);
    expect(state(rail)).toBe("closed");
    enter(rail);
    wait(HOVER_OPEN_MS);
    leave(rail);
    wait(HOVER_CLOSE_MS / 2);
    enter(rail);
    wait(HOVER_CLOSE_MS * 2);
    expect(state(rail)).toBe("open");
  });

  it("touch is not hover", () => {
    const rail = renderRailOnly();
    enter(rail, "touch");
    wait(HOVER_OPEN_MS * 2);
    expect(state(rail)).toBe("closed");
  });

  it("opened from the toggle, it stays open when the pointer leaves", () => {
    const rail = renderRailOnly();
    act(() => screen.getByRole("button", { name: "Expand sidebar" }).click());
    leave(rail);
    wait(HOVER_CLOSE_MS * 2);
    expect(state(rail)).toBe("open");
  });

  it("navigating closes a hover-opened rail, and a hover still pending does not open it on the new page", () => {
    const { rerender } = render(<SideNav />);
    const rail = document.querySelector("[data-app-sidenav]") as HTMLElement;
    enter(rail);
    wait(HOVER_OPEN_MS);
    expect(state(rail)).toBe("open");
    mockedUsePathname.mockReturnValue("/study");
    rerender(<SideNav />);
    expect(state(rail)).toBe("closed");
    // the pointer is back on the rail, then a navigation lands before the delay
    leave(rail);
    enter(rail);
    mockedUsePathname.mockReturnValue("/library");
    rerender(<SideNav />);
    wait(HOVER_OPEN_MS * 2);
    expect(state(rail)).toBe("closed");
  });
});

describe("SideNav — in a recording (the landing page's picture of the app)", () => {
  beforeEach(() => {
    mockedUsePathname.mockReturnValue("/");
    mockUser.userName = "Andres";
    mockUser.isAuthenticated = false;
    mockUser.isAdmin = true;
  });
  afterEach(() => {
    mockUser.isAuthenticated = true;
    mockUser.isAdmin = false;
    mockedUsePathname.mockReturnValue("/dashboard");
  });

  const recording = (pathname: string, onNavigate = vi.fn()) => ({ pathname, userName: "Maya", onNavigate });
  const link = (href: string) => document.querySelector(`[data-app-sidenav] a[data-testid="nav-link-${href.slice(1)}"]`) as HTMLAnchorElement;
  const marked = (href: string) => link(href).style.fontWeight;

  it("stands on the recording's page under the sample student's name, whoever is signed in", () => {
    render(<SideNav recording={recording("/learn")} />);
    expect(marked("/learn")).toBe("600");
    expect(marked("/dashboard")).toBe("400");
    expect(screen.getByTestId("avatar").textContent).toBe("Maya");
    expect(screen.queryByText("Andres")).toBeNull();
    // never the visitor's admin link
    expect(document.querySelector('[data-app-sidenav] a[href^="/admin"]')).toBeNull();
  });

  it("a destination tells the recording and never navigates", () => {
    const onNavigate = vi.fn();
    render(<SideNav recording={recording("/learn", onNavigate)} />);
    const press = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => { link("/dashboard").dispatchEvent(press); });
    expect(onNavigate).toHaveBeenCalledWith("/dashboard");
    expect(press.defaultPrevented).toBe(true);
  });

  it("follows the recording from page to page, closing as the app's rail does on a navigation", () => {
    vi.useFakeTimers();
    const { rerender } = render(<SideNav recording={recording("/learn")} />);
    const rail = document.querySelector("[data-app-sidenav]") as HTMLElement;
    act(() => { fireEvent.pointerEnter(rail, { pointerType: "mouse" }); });
    act(() => { vi.advanceTimersByTime(HOVER_OPEN_MS); });
    expect(rail.getAttribute("data-floating")).toBe("open");
    rerender(<SideNav recording={recording("/dashboard")} />);
    expect(rail.getAttribute("data-floating")).toBe("closed");
    expect(marked("/dashboard")).toBe("600");
    expect(marked("/learn")).toBe("400");
    vi.useRealTimers();
  });

  it("is marked, so a phone's picture of the desktop app keeps its rail (components.css)", () => {
    const { unmount } = render(<SideNav recording={recording("/dashboard")} />);
    expect(document.querySelector("[data-app-sidenav]")!.hasAttribute("data-recorded")).toBe(true);
    expect(document.querySelector("[data-sidenav-slot]")!.hasAttribute("data-recorded")).toBe(true);
    unmount();
    mockUser.isAuthenticated = true;
    render(<SideNav />);
    expect(document.querySelector("[data-app-sidenav]")!.hasAttribute("data-recorded")).toBe(false);
  });
});
