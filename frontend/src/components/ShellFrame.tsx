"use client";

import React, { Suspense } from "react";
import { TopNav } from "./TopNav";
import { SideNav } from "./SideNav";
import { FeedbackFlow } from "./FeedbackFlow";
import { SessionFeedbackGlobal } from "./SessionFeedbackGlobal";
import { AchievementUnlockWatcher } from "./AchievementUnlockWatcher";
import { NavFeatureGate } from "./NavFeatureGate";
import { TourHost } from "./tour/TourHost";
import { useLayoutPref } from "@/lib/useLayoutPref";
import { useIsMobile } from "@/lib/useIsMobile";
import { MotionProvider } from "@/lib/motion";
import { ShellAsideProvider, ShellAsideSlot } from "./ShellAside";
import styles from "./ShellFrame.module.css";

/**
 * `100dvh`, not `100vh`: on iOS Safari `100vh` is the *large* viewport (the
 * height with the toolbar collapsed), so with the toolbar expanded a `100vh`
 * shell runs past the visual viewport and hides its own bottom edge — the
 * `/learn` composer, most visibly. Screens now fill `<main>` exactly (#331),
 * so there is no leftover scroll slack to drag that edge back into view.
 * `100dvh` tracks the visual viewport instead, and since the shell itself
 * never scrolls (`overflow: hidden`, inner panes scroll), the toolbar never
 * collapses and the value stays put — no resize thrash.
 *
 * On desktop (the side-nav layout) the page is one rounded panel inside the
 * nav's colour, 8px in from the window's top, right and bottom, and the nav
 * is a rail that opens over it (SideNav). Phones and the top-nav layout
 * preference have no rail to frame.
 */
export function ShellFrame({ children }: { children: React.ReactNode }) {
  // The app-wide framer-motion defaults (MOTION's timing, and reduced motion
  // honoured for every animation), mounted once here: every signed-in page
  // renders inside this client boundary, and React context reaches the
  // portalled modals and toasts too.
  return (
    <MotionProvider>
      <ShellAsideProvider>
        <ShellLayout>{children}</ShellLayout>
      </ShellAsideProvider>
    </MotionProvider>
  );
}

function ShellLayout({ children }: { children: React.ReactNode }) {
  const [pref] = useLayoutPref();
  const isMobile = useIsMobile();
  const useSidebar = pref === "sidebar" && !isMobile;

  if (useSidebar) {
    return (
      <div
        data-shell-frame=""
        className="flex flex-row h-dvh overflow-hidden relative bg-sidenav-bg"
      >
        <a href="#main-content" className="skip-link">Skip to content</a>
        <SideNav />
        <div
          data-shell-panel=""
          // A full-screen window beside it (ShellAside) takes its place; the page stays mounted.
          className="flex-1 min-w-0 flex flex-col relative my-2 mr-2 rounded-md overflow-hidden bg-bg [[data-shell-frame]:has(>[data-shell-aside]_[data-wide=true])_&]:hidden"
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
            // A classic scrollbar stops short of the panel's rounded corners.
            className="flex-1 overflow-y-auto min-w-0 relative [&::-webkit-scrollbar-track]:my-2"
          >
            <NavFeatureGate>{children}</NavFeatureGate>
          </main>
        </div>
        {/* A second window beside the page (ShellAside): the Tutor's artifacts. */}
        <ShellAsideSlot />
        <Suspense fallback={null}>
          <FeedbackFlow />
          <SessionFeedbackGlobal />
        </Suspense>
        <AchievementUnlockWatcher />
        {/* Keyed: the same element in both layouts, so crossing the mobile
            breakpoint keeps a running tour. */}
        <TourHost key="tour-host" />
      </div>
    );
  }

  return (
    <div className={`${styles.root} ${styles.rootColumn}`}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <TopNav />
      {/* Same element path to <main> as the sidebar layout (root → nav →
          wrapper div → main): crossing the mobile breakpoint swaps the nav but
          must NOT remount the page — a remount drops a screen's in-memory
          state (quiz results, a streaming chat turn, unsaved input). */}
      <div className={styles.body}>
        <main
          id="main-content"
          tabIndex={-1}
          // The "authed shell mounted" E2E anchor — see the sidebar layout above.
          data-testid="app-shell"
          // The shell's scrollport — see the sidebar layout above.
          data-scroll-container=""
          className={`${styles.main} ${styles.mainRaised}`}
        >
          <NavFeatureGate>{children}</NavFeatureGate>
        </main>
      </div>
      <Suspense fallback={null}>
        <FeedbackFlow />
        <SessionFeedbackGlobal />
      </Suspense>
      <TourHost key="tour-host" />
    </div>
  );
}
