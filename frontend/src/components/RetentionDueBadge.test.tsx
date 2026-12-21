// @vitest-environment jsdom
/**
 * Spec §13 A126: the "retention check due" mark on the Study nav entry — the
 * side rail (wide and narrow) and the phone bar (its closed menu, the Study
 * row inside it) — shown only while the shell's one read says a check is due.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const nav = vi.hoisted(() => ({ due: false, flags: {} as Record<string, string> }));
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
vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: nav.flags, ready: true }) }));
vi.mock("@/context/RetentionDueContext", () => ({
  useRetentionDue: () => ({ due: nav.due, courseIds: nav.due ? ["c1"] : [], refresh: () => {} }),
}));

import { SideNav } from "./SideNav";
import { PhoneNav } from "./PhoneNav";

describe("the retention-due mark", () => {
  beforeEach(() => { nav.due = false; nav.flags = {}; });
  afterEach(() => cleanup());

  it("marks the side rail's Study entry only while a check is due", () => {
    act(() => { render(<SideNav />); });
    expect(screen.queryByTestId("nav-retention-due")).toBeNull();
    cleanup();
    nav.due = true;
    act(() => { render(<SideNav />); });
    const study = screen.getByTestId("nav-link-study");
    expect(study.querySelector('[data-testid="nav-retention-due"]')).toBeTruthy();
    expect(study.getAttribute("aria-label")).toBe("Study, retention check due");
    expect(screen.getAllByTestId("nav-retention-due")).toHaveLength(1); // Study alone
    // The rail starts closed (an icon rail): each link is named by its label alone, no "due" suffix.
    expect(screen.getByTestId("nav-link-dashboard").getAttribute("aria-label")).toBe("Dashboard");
  });

  it("marks the phone bar's closed menu, then the Study row inside it", () => {
    nav.due = true;
    act(() => { render(<PhoneNav />); });
    const menu = screen.getByRole("button", { name: "Navigation menu, retention check due" });
    expect(screen.getByTestId("phonenav-menu-retention-due")).toBeTruthy();
    fireEvent.click(menu);
    expect(screen.getByTestId("phonenav-retention-due")).toBeTruthy();
    expect(screen.queryByTestId("phonenav-menu-retention-due")).toBeNull();
  });

  it("marks no closed phone menu while hide_study hides Study, the page the dot points at", () => {
    nav.due = true;
    nav.flags = { hide_study: "on" };
    act(() => { render(<PhoneNav />); });
    expect(screen.queryByTestId("phonenav-menu-retention-due")).toBeNull();
    const menu = screen.getByRole("button", { name: "Navigation menu" });
    fireEvent.click(menu);
    expect(screen.queryByTestId("phonenav-retention-due")).toBeNull();
    expect(screen.queryByRole("link", { name: /Study/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Dashboard/ })).toBeTruthy();
  });

  it("shows nothing in the phone bar while nothing is due", () => {
    act(() => { render(<PhoneNav />); });
    expect(screen.queryByTestId("phonenav-menu-retention-due")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Navigation menu" }));
    expect(screen.queryByTestId("phonenav-retention-due")).toBeNull();
    expect(screen.getByRole("link", { name: /Study/ })).toBeTruthy();
  });
});
