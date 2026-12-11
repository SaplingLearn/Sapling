"use client";

import React from "react";
import { cn } from "@/lib/cn";
import { useUser } from "@/context/UserContext";
import { ComposerCard, COMPOSER_FIELD } from "../../chat/ComposerFrames";
import { FullHeightScreen } from "../../FullHeightScreen";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { RecentArtifactsSkeleton } from "../chat/artifacts/RecentArtifacts";
import { UNSEEN_SHAPE, useRecentShape } from "../chat/artifacts/recentShape";
import ls from "../LoopLearn.module.css";
import { TUTOR_GUTTER } from "./gutter";
import { SECTION_LABEL } from "./sectionLabel";
import t from "./tutor.module.css";
import k from "./TutorShellSkeleton.module.css";
import { useToolArrival } from "@/lib/toolArrival";

const NBSP = " ";

/**
 * The Tutor while it loads: LoopLearn's own shell (tutor.module.css `.shell`)
 * with the Tutor sidebar and the home (New chat: the greeting, the message
 * box, a start and the recent artifacts) drawn as blocks, in the same
 * classes as TutorSidebar and ChatHome, so nothing moves when they land.
 *
 * Width comes from the shell, as LoopLearn's does (useTutorLayout: the 252px
 * sidebar opens only while the conversation keeps 560px beside it, so from an
 * 812px shell). This sheet's container query hides the sidebar below that and
 * shows the main column's Show sidebar corner instead, and a phone (useIsMobile:
 * below 768px) gets the page bar LoopLearn draws there, so the route's
 * server-rendered loading.tsx is right before any JS.
 */
export function TutorShellSkeleton() {
  // The Study hub's hand-off arrives here first (lib/toolArrival.ts).
  const arrival = useToolArrival();
  return (
    <FullHeightScreen className={cn(ls.screen, arrival.className)} style={arrival.style}>
      <div
        className={cn(t.shell, k.shell)}
        role="status"
        aria-busy="true"
        aria-label="Loading the tutor"
        data-testid="learn-skeleton"
      >
        <Sidebar />
        <div className={cn(t.main, "relative")}>
          {/* SidebarReopen in the corner: the glyph, in its 30px box. */}
          <span className={cn(k.reopen, "absolute top-4 left-3 size-7.5 place-items-center")} aria-hidden>
            <B className="size-4 rounded-xs" />
          </span>
          {/* A phone's page bar (LoopLearn renderTop): Show sidebar, Map, + New. */}
          <div className="hidden shrink-0 items-center gap-3 border-b border-b-border bg-bg px-4 py-3 max-md:flex" aria-hidden>
            <span className="grid size-7.5 place-items-center"><B className="size-4 rounded-xs" /></span>
            <div className="ml-auto flex items-center gap-2">
              <B className="h-7.5 w-12" />
              <B className="h-7.5 w-14" />
            </div>
          </div>
          <div className={t.body}>
            <div className={t.center}>
              <HomeFrame />
            </div>
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}

/**
 * The page area alone, for LoopLearn's own wait inside its shell (the
 * sessions still loading, before the home or a session opens): the home as
 * blocks. `caption`, when a start is already in flight, says so in words.
 */
export function TutorPageSkeleton({ caption }: { caption?: string }) {
  return (
    <HomeFrame
      status={{ label: caption ?? "Loading your sessions", testId: "tutor-page-skeleton" }}
      caption={caption}
    />
  );
}

/** A line of text as a bar: the line box in the text's own type (so it is
 *  exactly as tall as the text), the bar centred in it. */
function Line({ type, bar, center = false }: { type?: string; bar: string; center?: boolean }) {
  return (
    <div className={cn("relative", type)} aria-hidden>
      {NBSP}
      <B className={cn("absolute top-1/2 -translate-y-1/2", center ? "left-1/2 -translate-x-1/2" : "left-0", bar)} />
    </div>
  );
}

/**
 * The home (ChatHome) in its own classes: the greeting and its line, the
 * message box (ComposerCard: the field, the "+", the course and Send), one
 * start under it, then the recent artifacts card in the shape this browser
 * last saw it (HomeSlot's own skeleton; one row when it has not seen one).
 */
function HomeFrame({ status, caption }: { status?: { label: string; testId: string }; caption?: string }) {
  const { userId } = useUser();
  const shape = useRecentShape(userId, null) ?? UNSEEN_SHAPE;
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      role={status ? "status" : undefined}
      aria-busy={status ? "true" : undefined}
      aria-label={status?.label}
      data-testid={status?.testId}
    >
      <div className="my-auto flex flex-col py-10">
        <div className={cn("flex shrink-0 justify-center pb-1.5 text-center", TUTOR_GUTTER)}>
          <div className="flex w-full min-w-0 flex-col items-center">
            <Line type="h-serif w-full text-6xl leading-[1.15] max-md:text-4xl" bar="h-[0.62em] w-120 max-w-[90%]" center />
            {/* The line under it: one on a wide page, two on a phone. */}
            <div className="mt-2 flex w-full max-w-140 flex-col">
              <Line type="body-serif text-base leading-[1.55]" bar="h-[0.62em] w-116 max-w-[92%]" center />
              <Line type="body-serif text-base leading-[1.55] md:hidden" bar="h-[0.62em] w-36" center />
            </div>
          </div>
        </div>
        <div className={cn("pt-3.5", TUTOR_GUTTER)}>
          <div className="mx-auto flex max-w-215 flex-col gap-3.5">
            <div className="flex flex-col gap-2">
              <ComposerCard
                field={(
                  <div className={cn(COMPOSER_FIELD, "pt-4 text-lg")} aria-hidden>
                    <Line bar="h-[0.62em] w-72 max-w-[70%]" />
                    <div>{NBSP}</div>
                  </div>
                )}
                left={<span className="grid size-8 place-items-center" aria-hidden><B className="size-3.5 rounded-xs" /></span>}
                right={<><B className="h-8 w-24 rounded-full" /><B className="size-8 rounded-full" /></>}
              />
              <div className="flex justify-center" aria-hidden>
                <span className="skeleton inline-flex w-41 rounded-full border border-transparent px-3.5 py-1.5 text-sm leading-[1.3]">{NBSP}</span>
              </div>
            </div>
            <RecentArtifactsSkeleton shape={shape} />
          </div>
        </div>
        {caption && <p className="mt-4 mb-0 text-center text-md text-text-dim">{caption}</p>}
      </div>
    </div>
  );
}

/** A sidebar section's head (TutorSidebar SectionHead): its label, and "All". */
function SectionHead({ label, all = false }: { label: string; all?: boolean }) {
  return (
    <div className="flex items-center justify-between px-2 pb-1">
      <span className={SECTION_LABEL}>{label}</span>
      {all && <Line type="text-md" bar="h-2.5 w-4" />}
    </div>
  );
}

/** TutorSidebar's row (34px; `ROW_BASE`), its padding and type. */
const ROW = "flex min-h-8.5 w-full gap-2.25 rounded-sm border border-transparent px-2 py-1.25 text-md";
const ROW_BARS = ["w-28", "w-22", "w-32", "w-24"];

/** The Tutor sidebar (TutorSidebar): its title and Hide, New plan and New
 *  chat, the search, then Courses, Plans and Chats. */
function Sidebar() {
  return (
    <div className={k.side}>
      <div className="flex w-63 min-w-0 shrink-0 flex-col overflow-hidden border-r border-r-border bg-bg-subtle" aria-hidden>
        <div className="flex shrink-0 flex-col gap-4.5 px-3 pt-4 pb-4.5">
          <div className="flex items-center justify-between px-1.5">
            <div className="h-serif m-0 text-2xl font-medium tracking-[-0.01em]">Tutor</div>
            <span className="grid size-7.5 place-items-center"><B className="size-4 rounded-xs" /></span>
          </div>
          <div className="flex gap-1.5">
            <B className="h-7.5 flex-1" />
            <B className="h-7.5 flex-1" />
          </div>
          <div className="flex h-9 items-center gap-2 rounded-md border border-border-strong bg-bg-panel pr-1.5 pl-3">
            <B className="size-3.5 rounded-full" />
            <B className="h-2.5 w-32" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-hidden px-3 pb-6">
          <div className="flex flex-col gap-0.5">
            <SectionHead label="Courses" />
            {ROW_BARS.map((w, i) => (
              <div key={i} className={cn(ROW, "items-center")}>
                <B className="size-2.25 shrink-0 rounded-full" />
                <Line type="min-w-0 flex-1" bar={cn("h-2.5", w)} />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-0.5">
            <SectionHead label="Plans" all />
            <ChatRow bar="w-30" />
          </div>
          <div className="flex flex-col gap-0.5">
            <SectionHead label="Chats" all />
            {ROW_BARS.slice(0, 3).map((w, i) => <ChatRow key={i} bar={w} />)}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A plan or chat row (`ROW_STACK`): the glyph on the title's line, the title
 *  over its meta line. */
function ChatRow({ bar }: { bar: string }) {
  return (
    <div className={cn(ROW, "items-start")}>
      <span className="grid h-lh w-4 shrink-0 place-items-center"><B className="size-3.5 rounded-xs" /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <Line bar={cn("h-2.5", bar)} />
        <Line type="text-sm" bar="h-2 w-12" />
      </div>
    </div>
  );
}
