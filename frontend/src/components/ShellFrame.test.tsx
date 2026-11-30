// @vitest-environment jsdom
/**
 * ShellFrame: the framed shell behind `shell_frame` (desktop side-nav layout
 * only), and that with the flag off the shell is exactly the plain one.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const { state } = vi.hoisted(() => ({
  state: {
    flags: {} as Record<string, string>, ready: true, mobile: false, pref: "sidebar" as "sidebar" | "topnav",
    userId: "u1" as string | null, userReady: true, remembered: null as Record<string, string> | null,
  },
}));

vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: state.flags, ready: state.ready }),
  readLastKnownFlags: () => state.remembered,
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: state.userId, userReady: state.userReady }) }));
vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/lib/useLayoutPref", () => ({ useLayoutPref: () => [state.pref, vi.fn()] }));
vi.mock("./SideNav", () => ({ SideNav: ({ floating }: { floating?: boolean }) => <aside data-testid="sidenav" data-floating-prop={String(!!floating)} /> }));
vi.mock("./TopNav", () => ({ TopNav: () => <nav data-testid="topnav" /> }));
vi.mock("./ShellActions", () => ({ ShellCornerActions: () => null }));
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
  Object.assign(state, { flags: {}, ready: true, mobile: false, pref: "sidebar", userId: "u1", userReady: true, remembered: null });
});
afterEach(cleanup);

describe("ShellFrame — shell_frame", () => {
  it("off: the plain shell, with nothing of the frame on it", () => {
    const { main, panel, root } = renderShell();
    expect(root.hasAttribute("data-shell-frame")).toBe(false);
    expect(panel.hasAttribute("data-shell-panel")).toBe(false);
    expect(root.className).toBe("flex flex-row h-dvh overflow-hidden relative");
    expect(panel.className).toBe("flex-1 min-w-0 flex flex-col relative");
    expect(main.className).toBe("flex-1 overflow-y-auto min-w-0 relative");
    expect(screen.getByTestId("sidenav").getAttribute("data-floating-prop")).toBe("false");
  });

  it("on: the page is a rounded panel 8px inside the nav's colour, and the nav floats", () => {
    state.flags = { shell_frame: "on" };
    const { main, panel, root } = renderShell();
    expect(root.hasAttribute("data-shell-frame")).toBe(true);
    expect(twStyle(root).backgroundColor).toBe("var(--sidenav-bg)");
    expect(panel.hasAttribute("data-shell-panel")).toBe(true);
    expect(panel).toHaveTwStyle({ marginTop: "8px", marginBottom: "8px", marginRight: "8px", borderRadius: "10px", overflow: "hidden" });
    expect(twStyle(panel).backgroundColor).toBe("var(--bg)");
    // <main> is still the scrollport, and still the E2E anchor
    expect(main.hasAttribute("data-scroll-container")).toBe(true);
    expect(twStyle(main).overflowY).toBe("auto");
    expect(screen.getByTestId("sidenav").getAttribute("data-floating-prop")).toBe("true");
  });

  it("on, on a phone or with the top-nav preference: no frame (there is no rail to frame)", () => {
    state.flags = { shell_frame: "on" };
    state.mobile = true;
    const { main } = renderShell();
    expect(screen.getByTestId("topnav")).toBeTruthy();
    expect(document.querySelector("[data-shell-frame]")).toBeNull();
    expect(main.className).toBe("flex-1 overflow-y-auto min-w-0 relative z-1");
    cleanup();
    state.mobile = false;
    state.pref = "topnav";
    renderShell();
    expect(screen.getByTestId("topnav")).toBeTruthy();
    expect(document.querySelector("[data-shell-frame]")).toBeNull();
  });

  it("while this load's flags are in flight, the student's last-known value decides (no jump on reload)", () => {
    state.ready = false;
    state.remembered = { shell_frame: "on" };
    expect(renderShell().root.hasAttribute("data-shell-frame")).toBe(true);
    cleanup();
    state.remembered = { shell_frame: "off" };
    expect(renderShell().root.hasAttribute("data-shell-frame")).toBe(false);
    cleanup();
    // nobody known yet: never framed from storage
    state.remembered = { shell_frame: "on" };
    state.userReady = false;
    expect(renderShell().root.hasAttribute("data-shell-frame")).toBe(false);
  });
});
