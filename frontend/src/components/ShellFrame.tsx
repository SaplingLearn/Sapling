"use client";

import React, { Suspense } from "react";
import { TopNav } from "./TopNav";
import { SideNav } from "./SideNav";
import { ShellCornerActions } from "./ShellActions";
import { FeedbackFlow } from "./FeedbackFlow";
import { SessionFeedbackGlobal } from "./SessionFeedbackGlobal";
import { AchievementUnlockWatcher } from "./AchievementUnlockWatcher";
import { NavFeatureGate } from "./NavFeatureGate";
import { useLayoutPref } from "@/lib/useLayoutPref";
import { useIsMobile } from "@/lib/useIsMobile";
import { readLastKnownFlags, useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { cn } from "@/lib/cn";

/**
 * The framed shell (`shell_frame`; desktop side-nav layout only): the page is
 * one rounded panel inside the nav's colour, 8px in from the window's top,
 * right and bottom, and the nav is a rail that opens over it (SideNav's
 * `floating`). Until this load's flags are in, the student's last-known value
 * decides, so a reload does not draw the old shell first and then jump.
 */
function useShellFrame(): boolean {
  const { flags, ready } = useFlagMap();
  const { userId, userReady } = useUser();
  if (ready) return flags.shell_frame === "on";
  return userReady && !!userId && readLastKnownFlags(userId)?.shell_frame === "on";
}

/**
 * `100dvh`, not `100vh`: on iOS Safari `100vh` is the *large* viewport (the
 * height with the toolbar collapsed), so with the toolbar expanded a `100vh`
 * shell runs past the visual viewport and hides its own bottom edge — the
 * `/learn` composer, most visibly. Screens now fill `<main>` exactly (#331),
 * so there is no leftover scroll slack to drag that edge back into view.
 * `100dvh` tracks the visual viewport instead, and since the shell itself
 * never scrolls (`overflow: hidden`, inner panes scroll), the toolbar never
 * collapses and the value stays put — no resize thrash.
 */
export function ShellFrame({ children }: { children: React.ReactNode }) {
  const [pref] = useLayoutPref();
  const isMobile = useIsMobile();
  const useSidebar = pref === "sidebar" && !isMobile;
  const framed = useShellFrame();

  if (useSidebar) {
    return (
      <div
        data-shell-frame={framed ? "" : undefined}
        className={cn("flex flex-row h-dvh overflow-hidden relative", framed && "bg-sidenav-bg")}
      >
        <a href="#main-content" className="skip-link">Skip to content</a>
        <SideNav floating={framed} />
        <div
          data-shell-panel={framed ? "" : undefined}
          className={cn("flex-1 min-w-0 flex flex-col relative", framed && "my-2 mr-2 rounded-md overflow-hidden bg-bg")}
        >
          <main
            id="main-content"
            tabIndex={-1}
            // The one stable "authed shell mounted" anchor for browser E2E
            // (#385); present in both layout variants so the layout pref
            // never matters to a locator.
            data-testid="app-shell"
            // The shell's scrollport: the root above is height:100dvh/overflow:hidden,
            // so this — not <body> — is what scrolls. `useScrollLock` targets it.
            data-scroll-container=""
            // Framed: a classic scrollbar stops short of the panel's rounded corners.
            className={cn("flex-1 overflow-y-auto min-w-0 relative", framed && "[&::-webkit-scrollbar-track]:my-2")}
          >
            <NavFeatureGate>{children}</NavFeatureGate>
          </main>
          {/* Outside <main>, so it never scrolls with the page. */}
          <ShellCornerActions />
        </div>
        <Suspense fallback={null}>
          <FeedbackFlow />
          <SessionFeedbackGlobal />
        </Suspense>
        <AchievementUnlockWatcher />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden relative"
    >
      <a href="#main-content" className="skip-link">Skip to content</a>
      <TopNav />
      <main
        id="main-content"
        tabIndex={-1}
        // The "authed shell mounted" E2E anchor — see the sidebar layout above.
        data-testid="app-shell"
        // The shell's scrollport — see the sidebar layout above.
        data-scroll-container=""
        className="flex-1 overflow-y-auto min-w-0 relative z-1"
      >
        <NavFeatureGate>{children}</NavFeatureGate>
      </main>
      <Suspense fallback={null}>
        <FeedbackFlow />
        <SessionFeedbackGlobal />
      </Suspense>
    </div>
  );
}
