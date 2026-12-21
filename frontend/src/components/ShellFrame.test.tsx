// @vitest-environment jsdom
/**
 * ShellFrame: on desktop the page is a rounded panel inside the nav's colour
 * and the side rail floats; a phone has PhoneNav's bar and no frame. There is
 * no layout preference: a stale `sapling_layout` in storage changes nothing.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const { state } = vi.hoisted(() => ({
  state: { mobile: false },
}));

vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("./SideNav", () => ({ SideNav: () => <aside data-testid="sidenav" /> }));
vi.mock("./PhoneNav", () => ({ PhoneNav: () => <nav data-testid="phonenav" /> }));
vi.mock("./FeedbackFlow", () => ({ FeedbackFlow: () => null }));
vi.mock("./SessionFeedbackGlobal", () => ({ SessionFeedbackGlobal: () => null }));
vi.mock("./AchievementUnlockWatcher", () => ({ AchievementUnlockWatcher: () => null }));
vi.mock("./NavFeatureGate", () => ({ NavFeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { ShellFrame } from "./ShellFrame";
import { twStyle } from "@/test-utils/twStyle";

function renderShell() {
  render(<ShellFrame><p>page</p></ShellFrame>);
  const main = screen.getByTestId("app-shell");
  const panel = main.parentElement as HTMLElement;
  return { main, panel, root: panel.parentElement as HTMLElement };
}

beforeEach(() => {
  Object.assign(state, { mobile: false });
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("ShellFrame — the frame", () => {
  it("desktop: the page is a rounded panel 8px inside the nav's colour", () => {
    const { main, panel, root } = renderShell();
    expect(screen.getByTestId("sidenav")).toBeTruthy();
    expect(root.hasAttribute("data-shell-frame")).toBe(true);
    expect(twStyle(root).backgroundColor).toBe("var(--sidenav-bg)");
    expect(panel.hasAttribute("data-shell-panel")).toBe(true);
    expect(panel).toHaveTwStyle({ marginTop: "8px", marginBottom: "8px", marginRight: "8px", borderRadius: "10px", overflow: "hidden" });
    expect(twStyle(panel).backgroundColor).toBe("var(--bg)");
    // <main> is still the scrollport, and still the E2E anchor
    expect(main.hasAttribute("data-scroll-container")).toBe(true);
    expect(twStyle(main).overflowY).toBe("auto");
  });

  it("desktop: the side rail even when an old top-bar preference is stored", () => {
    window.localStorage.setItem("sapling_layout", "topnav");
    renderShell();
    expect(screen.getByTestId("sidenav")).toBeTruthy();
    expect(screen.queryByTestId("phonenav")).toBeNull();
    expect(document.querySelector("[data-shell-frame]")).toBeTruthy();
  });

  it("on a phone: the phone bar and no frame (there is no rail to frame)", () => {
    state.mobile = true;
    const { main } = renderShell();
    expect(screen.getByTestId("phonenav")).toBeTruthy();
    expect(screen.queryByTestId("sidenav")).toBeNull();
    expect(document.querySelector("[data-shell-frame]")).toBeNull();
    // No rounded panel around the page either: <main> sits straight in the column.
    expect(document.querySelector("[data-shell-panel]")).toBeNull();
    expect(main.closest("[data-shell-panel]")).toBeNull();
  });
});
