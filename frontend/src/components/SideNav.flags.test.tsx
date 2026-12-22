// @vitest-environment jsdom
/**
 * SideNav × hide_* feature flags (#620): a hidden destination renders no row,
 * a section emptied by flags drops its header, and flagged rows wait for the
 * flags to load. The phone bar (PhoneNav) renders the same
 * `useVisibleNavSections` list (lib/navFeatures.ts): the last test pins the
 * two together.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userName: "Andres", avatarUrl: null, isAdmin: false, isAuthenticated: true }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentPropsWithoutRef<"a">) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("./Avatar", () => ({ Avatar: () => null }));
vi.mock("./Icon", () => ({ Icon: () => null }));
vi.mock("./ShellActions", () => ({ ShellActions: () => null }));
let flagState: { flags: Record<string, string>; ready: boolean } = { flags: {}, ready: true };
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => flagState }));

import { SideNav } from "./SideNav";
import { PhoneNav } from "./PhoneNav";
import { visibleNavSections } from "@/lib/navFeatures";

function renderRail() {
  act(() => { render(<SideNav />); });
}

describe("SideNav hide_* flags", () => {
  beforeEach(() => { flagState = { flags: {}, ready: true }; });
  afterEach(() => cleanup());

  it("shows every destination when no flag is on", () => {
    renderRail();
    for (const r of ["dashboard", "learn", "study", "course-planner"]) {
      expect(screen.getByTestId(`nav-link-${r}`)).toBeTruthy();
    }
  });

  it("drops a hidden destination and keeps the rest", () => {
    flagState = { flags: { hide_study: "on", hide_library: "off" }, ready: true };
    renderRail();
    expect(screen.queryByTestId("nav-link-study")).toBeNull();
    expect(screen.getByTestId("nav-link-library")).toBeTruthy();
  });

  it("drops a section's header when all its destinations are hidden", () => {
    flagState = { flags: { hide_social: "on", hide_achievements: "on" }, ready: true };
    renderRail();
    expect(screen.queryByText("Community")).toBeNull();
    expect(screen.getByText("Organize")).toBeTruthy();
  });

  it("holds flagged destinations back until flags load; Settings stays", () => {
    flagState = { flags: {}, ready: false };
    renderRail();
    expect(screen.getByTestId("nav-link-dashboard")).toBeTruthy();
    expect(screen.getByTestId("nav-link-settings")).toBeTruthy();
    expect(screen.queryByTestId("nav-link-study")).toBeNull();
    expect(screen.queryByTestId("nav-link-learn")).toBeNull();
  });

  it("the phone bar's menu lists the rail's destinations, flags and all", () => {
    const flags = { hide_study: "on", hide_social: "on", hide_achievements: "on" };
    flagState = { flags, ready: true };
    const expected = visibleNavSections((f) => flags[f as keyof typeof flags] === "on")
      .flatMap((sec) => sec.items.map((i) => i.href));
    renderRail();
    for (const href of expected) expect(screen.getByTestId(`nav-link-${href.slice(1)}`)).toBeTruthy();
    expect(screen.queryByTestId("nav-link-study")).toBeNull();
    cleanup();
    act(() => { render(<PhoneNav />); });
    fireEvent.click(screen.getByRole("button", { name: "Navigation menu" }));
    // Every link but the bar's own wordmark (home) is a menu row.
    const rows = screen.getAllByRole("link")
      .filter((a) => a.getAttribute("aria-label") !== "Sapling — home")
      .map((a) => a.getAttribute("href"));
    expect(rows).toEqual(expected);
  });
});
