import React from "react";
import { cn } from "@/lib/cn";
import { SkeletonBlock as B } from "../SkeletonBlock";

/**
 * The Dashboard while it loads: the same frame as the loaded page, block for
 * block, so nothing moves when the data lands. The frames (cards, the graph
 * stage, the tracks, the bottom bar) carry the page's own classes; the text
 * and the data are shimmer bars, each centred in a box the height of the line
 * it stands for.
 *
 * The phone layout is switched by CSS (`md:` / `max-md:`, the same 768px as
 * useIsMobile), not by `useIsMobile`, so the route's loading.tsx, rendered on
 * the server before any JS, already paints the right one.
 *
 * `sidebar` (the default, and the only layout the server can know) is the
 * graph stage (DashboardStage) on a desktop, and on a phone the hero, the
 * knowledge map card and the Today column (TodayColumn's `column` variant).
 * `topnav` is the top-nav layout's three columns (Dashboard.tsx
 * renderLegacyGrid): My courses + Upcoming, the hero and the map, then the
 * week, the stats and Learn next; a phone gets the tabs and the courses tab.
 */
export function DashboardSkeleton({ variant = "sidebar" }: { variant?: "sidebar" | "topnav" }) {
  return (
    <div
      className="min-h-full flex flex-col"
      data-testid="dashboard-skeleton"
      data-variant={variant}
      role="status"
      aria-busy="true"
      aria-label="Loading your dashboard"
    >
      {variant === "topnav" ? <TopNavLayout /> : <SidebarLayout />}
    </div>
  );
}

/** One line of text: a box the line's height, the bar centred in it. */
function Line({ className, bar }: { className?: string; bar: string }) {
  return (
    <div className={cn("flex items-center", className)}>
      <B className={bar} />
    </div>
  );
}

function SidebarLayout() {
  return (
    <>
      <Stage />
      <div className="md:hidden pt-2 px-5 pb-4 grid gap-4 grid-cols-[1fr] [align-items:start]">
        <div className="flex flex-col gap-3.5 min-w-0 min-h-0 self-stretch">
          <Hero />
          <PhoneActions />
          <GraphCard coursesKey />
        </div>
        <Today stage={false} />
      </div>
    </>
  );
}

/** DashboardStage: the graph on the warm wash, the greeting top-left, the
 *  actions and the cards top-right, the count and the tier key bottom-left,
 *  the search / panels / zoom bar bottom-right. */
function Stage() {
  return (
    <div className="max-md:hidden relative flex-1 min-h-150 overflow-hidden [background:var(--surface-stage)]">
      <div className="absolute top-26 bottom-20 left-0 right-102">
        <Nodes courses={STAGE_COURSES} small={STAGE_SMALL} />
      </div>

      <div className="absolute left-10 top-8.5 max-w-150">
        <Hero />
      </div>

      <div className="absolute left-10 bottom-7 flex flex-col gap-2.5">
        <Line className="h-6" bar="w-92 h-4" />
        <div className="self-start -ml-2 flex items-center py-1 px-2 border border-transparent">
          <div className="flex gap-4">
            {TIER_WORDS.map((w) => (
              <div key={w} className="flex items-center gap-1.5 h-4.5">
                <B className="size-2.25 rounded-full" />
                <B className={cn("h-2.5", w)} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="absolute top-7.5 right-6 bottom-16 w-90 flex flex-col gap-4">
        <div className="flex justify-end shrink-0">
          <div className="flex gap-2 shrink-0 items-center">
            <B className="h-10 w-27" />
            <B className="h-10 w-33.25" />
          </div>
        </div>
        <div className="min-h-0 overflow-y-auto">
          <Today stage />
        </div>
      </div>

      <div className="absolute right-6 bottom-4.5 flex items-center gap-0.5 bg-bg-panel border border-border rounded-md shadow-md p-0.75">
        <B className="w-7.5 h-6.5 rounded-xs" />
        <span aria-hidden className="w-px h-4 mx-0.5 bg-border" />
        <B className="w-7.5 h-6.5 rounded-xs" />
        <span aria-hidden className="w-px h-4 mx-0.5 bg-border" />
        <B className="w-23.5 h-6.5 rounded-xs" />
      </div>
    </div>
  );
}

/** The stage's tier key words (Proficient, Developing, Getting started, Not started). */
const TIER_WORDS = ["w-12.75", "w-15", "w-20", "w-14.75"];

/** Where the stage graph's nodes fall, in its lane: four course groups. */
const STAGE_COURSES = ["left-[49.6%] top-[21%]", "left-[26.4%] top-[63.4%]", "left-[67.2%] top-[67.1%]", "left-[49.8%] top-[91.3%]"];
const STAGE_SMALL = [
  "left-[40.4%] top-[12.6%]", "left-[35.3%] top-[23.1%]", "left-[51.8%] top-[7%]", "left-[64.7%] top-[7.7%]", "left-[60.4%] top-[38.7%]",
  "left-[22.7%] top-[50%]", "left-[34.6%] top-[54.6%]", "left-[41%] top-[64.6%]", "left-[14%] top-[79.7%]",
  "left-[64.5%] top-[48%]", "left-[73.6%] top-[55.9%]", "left-[86.1%] top-[58.7%]", "left-[55.5%] top-[81.7%]",
];
/** The same in the knowledge-map card (phone, top-nav layout). */
const CARD_COURSES = ["left-[28.3%] top-[25.2%]", "left-[71.3%] top-[25.8%]", "left-[35%] top-[73%]", "left-[78.1%] top-[66%]"];
const CARD_SMALL = [
  "left-[18.4%] top-[16.9%]", "left-[12.9%] top-[27.3%]", "left-[30.6%] top-[11.2%]", "left-[44.8%] top-[11.8%]", "left-[40.5%] top-[42.4%]",
  "left-[67.2%] top-[12.5%]", "left-[80.3%] top-[17.1%]", "left-[87.3%] top-[27%]", "left-[57.7%] top-[41.8%]",
  "left-[31.8%] top-[53.9%]", "left-[42%] top-[61.8%]", "left-[55.6%] top-[64.6%]", "left-[22.3%] top-[87.3%]",
];

/** The graph's outline: a blob and its label per course, a dot per concept. */
function Nodes({ courses, small }: { courses: string[]; small: string[] }) {
  return (
    <>
      {courses.map((at) => (
        <div key={at} className={cn("absolute flex flex-col items-center gap-1 -translate-x-1/2 -translate-y-4", at)}>
          <B className="size-8 rounded-full" />
          <B className="w-12 h-2.5" />
        </div>
      ))}
      {small.map((at) => (
        <B key={at} className={cn("absolute size-3.5 rounded-full -translate-x-1/2 -translate-y-1/2", at)} />
      ))}
    </>
  );
}

/** renderHeroBlock: the greeting, then the quote (one line; two on a phone).
 *  `centered` is the top-nav layout's desktop hero. */
function Hero({ centered = false }: { centered?: boolean }) {
  const line = centered ? "md:justify-center" : undefined;
  return (
    <div className="py-3.5 px-1 md:pt-1.5 md:px-0 md:pb-4.5">
      <Line className={cn("h-9.75 md:h-12", line)} bar="w-70 h-6.5 md:w-93 md:h-8" />
      <div className="mt-2">
        <Line className={cn("h-5.5", line)} bar="w-full max-w-120 h-3" />
        <Line className="h-5.25 md:hidden" bar="w-48 h-3" />
      </div>
    </div>
  );
}

/** renderMobileMetaRow: Start learning, right-aligned, on a phone only. */
function PhoneActions() {
  return (
    <div className="md:hidden flex flex-col gap-2">
      <div className="flex items-center justify-end gap-2 flex-wrap">
        <B className="h-8.5 w-30.5" />
      </div>
    </div>
  );
}

/** The course chips in the map card's header (top-nav layout). */
const CHIP_CODES = ["w-8.5", "w-12.5", "w-10", "w-12.5"];

/** renderGraphCard: the header, then the map with KnowledgeGraph's own
 *  controls (the colour toggle, the zoom stack, the tier key) and, in the
 *  sidebar layout, the courses key. */
function GraphCard({ chips = false, coursesKey = false }: { chips?: boolean; coursesKey?: boolean }) {
  return (
    <div className="flex flex-col gap-4 min-w-0 flex-1 min-h-0">
      <div className="card p-0 overflow-hidden relative min-h-105 flex flex-col flex-1">
        <div className="flex items-center justify-between py-4 px-5.5 border-b border-b-border">
          {/* With the chips beside it, a phone wraps the title onto three
              lines and the chips two to a row, the button under them. */}
          <div>
            <Line className="h-5" bar="w-32 h-2.5" />
            <Line className="mt-0.5 h-5.75" bar={cn("w-63 h-4", chips && "max-md:w-28")} />
            {chips && <Line className="md:hidden h-5.75" bar="w-24 h-4" />}
            {chips && <Line className="md:hidden h-5.75" bar="w-16 h-4" />}
          </div>
          <div className={cn("flex gap-2.5 flex-wrap items-center", chips && "max-md:max-w-46")}>
            {chips && CHIP_CODES.map((w, i) => (
              <div key={i} className="flex items-center gap-1.5 h-5.25 py-0.5 px-1">
                <B className="size-2.5 rounded-full" />
                <B className={cn("h-2", w)} />
              </div>
            ))}
            <B className="w-8.5 h-6" />
          </div>
        </div>
        <div className="relative flex-1 min-h-105">
          <Nodes courses={CARD_COURSES} small={CARD_SMALL} />
          <B className="absolute left-3 top-3 w-29 h-6.75" />
          <B className="absolute right-3 top-3 w-8.75 h-21.75" />
          {/* The tier key wraps to two rows on a phone; beside the courses
              key it stops short of it, as its words do. */}
          <B className={cn("absolute left-3 bottom-3 h-12.75 md:w-86 md:h-7.75", coursesKey ? "w-61" : "w-81")} />
          {coursesKey && (
            <div className="absolute bottom-3.5 right-3.5 py-1.5 px-2 flex flex-col gap-px">
              {CHIP_CODES.map((w, i) => (
                <div key={i} className="flex items-center gap-1.75 py-0.75 h-6">
                  <B className="size-2.25 rounded-full" />
                  <B className={cn("h-2.5", w)} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** TodayColumn: the streak, today's plan and courses (`stage`), or the
 *  streak, courses and today's plan with its four reserved rows (`column`). */
function Today({ stage }: { stage: boolean }) {
  const courses = (
    <div className={cn("card py-4 px-4.5 flex flex-col min-h-0", stage ? "shadow-md" : "flex-1")}>
      <div className="flex items-center justify-between gap-2">
        <Line className="h-5" bar="w-14 h-2.5" />
        <Line className="h-6 -mr-2 px-2" bar="w-13 h-2.5" />
      </div>
      <div className="mt-1 flex flex-col justify-between gap-1">
        {CHIP_CODES.map((w, i) => <CourseRow key={i} code={w} />)}
      </div>
      <div className="flex items-start justify-between gap-2 mt-4.5 pt-3 border-t border-t-border">
        <div className="flex items-center gap-1.5 h-6.5">
          <B className="w-4 h-5.5" />
          <B className="w-34 h-2.5" />
        </div>
      </div>
      <B className="h-2 mt-2 rounded-full" />
      <Line className="mt-1.5 h-4.25" bar="w-14 h-2" />
    </div>
  );
  const plan = (
    <div className={cn("card pt-4 px-4.5", stage ? "pb-4.5 shadow-md" : "pb-7")}>
      <div className="flex justify-between">
        <Line className="h-4.5" bar="w-24 h-2.5" />
        <Line className="h-4.5" bar="w-15 h-2.5" />
      </div>
      <div className="h-1 rounded-full bg-bg-soft mt-2 mb-2.5" />
      <div className={cn("flex flex-col gap-1.5", !stage && "min-h-62.5")}>
        <PlanRow className="py-1.75 px-1" />
        <PlanRow className="p-2.75 bg-bg-subtle" chip />
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4 min-w-0 min-h-0">
      <div
        className={cn(
          "card py-3.5 px-4.5 [background:linear-gradient(170deg,_color-mix(in_srgb,_var(--warn-soft)_55%,_var(--bg-panel)),_var(--bg-panel)_65%)] border-[color-mix(in_srgb,_var(--warn-soft)_70%,_var(--border))]",
          stage && "shadow-md",
        )}
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="flex items-center gap-1.5 h-8.5">
            <B className="w-5 h-6 -ml-1" />
            <B className="w-5 h-6.5" />
            <B className="w-8 h-2.5 self-end mb-1.5" />
          </div>
          <Line className="ml-auto h-4" bar="w-22 h-2.5" />
        </div>
        <div className="grid grid-cols-[repeat(7,_1fr)] gap-1">
          {WEEK.map((d) => (
            <div key={d}>
              <Line className="h-4.25 justify-center" bar="w-2 h-2" />
              <B className="mt-0.75 mx-auto size-6" />
            </div>
          ))}
        </div>
      </div>
      {stage ? plan : courses}
      {stage ? courses : plan}
    </div>
  );
}

const WEEK = ["mo", "tu", "we", "th", "fr", "sa", "su"];

/** PlanRow: the check, the title over its meta line, and (an open item) its chip. */
function PlanRow({ className, chip = false }: { className: string; chip?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 rounded-md", className)}>
      <B className="size-4.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <Line className="h-5" bar="w-36 h-3" />
        <Line className="h-4" bar="w-28 h-2" />
      </div>
      {chip && <B className="w-12.5 h-6.5 rounded-full shrink-0" />}
    </div>
  );
}

/** CourseProgressRow: the dot, the code and the percentage over the track. */
function CourseRow({ code, className }: { code: string; className?: string }) {
  return (
    <div className={className}>
      <div className="flex justify-between items-center h-4.5 mb-1">
        <div className="flex items-center gap-2">
          <B className="size-2.5 rounded-full" />
          <B className={cn("h-2.5", code)} />
        </div>
        <B className="w-4 h-2" />
      </div>
      <div className="h-2 bg-bg-soft rounded-full" />
    </div>
  );
}

/** The top-nav layout (renderLegacyGrid). On a phone: the tabs, the hero and
 *  the map, then the courses tab; the right column is desktop-only. */
function TopNavLayout() {
  return (
    <>
      <div className="md:hidden flex gap-1.5 pt-3.5 px-5 pb-0">
        <B className="flex-1 h-9" />
        <B className="flex-1 h-9" />
      </div>
      <div className="grid gap-4 min-h-0 pt-2 px-5 pb-4 grid-cols-[1fr] [align-items:start] flex-[0_0_auto] md:pt-4.5 md:px-8 md:pb-6 md:grid-cols-[minmax(--spacing(60),--spacing(70))_minmax(0,1fr)_minmax(--spacing(60),--spacing(75))] md:items-stretch md:flex-1">
        <div className="flex flex-col gap-3.5 min-w-0 min-h-0 self-stretch">
          <Hero centered />
          <PhoneActions />
          <GraphCard chips />
        </div>

        <div className="md:order-first flex flex-col gap-4 min-w-0">
          <div className="card p-(--pad-lg)">
            <LegacyHead button="w-38" bar="w-28" />
            {CHIP_CODES.map((w, i) => <CourseRow key={i} code={w} className="mb-3" />)}
          </div>
          <div className="card p-(--pad-lg)">
            <LegacyHead button="w-20.5" bar="w-15" />
            <Line className="h-4.5" bar="w-36 h-2.5" />
          </div>
        </div>

        <div className="max-md:hidden flex flex-col gap-4 min-w-0">
          <div className="py-0 px-0.5 flex justify-end gap-2 min-h-7">
            <B className="h-8.5 w-30.5" />
          </div>
          <div className="card p-(--pad-lg)">
            <Line className="h-5 mb-2" bar="w-16 h-2.5" />
            <div className="h-12.75 mb-3.5 flex flex-col justify-evenly">
              <B className="w-full h-3.5" />
              <B className="w-3/5 h-3.5" />
            </div>
            <div className="grid grid-cols-[repeat(7,_1fr)] gap-1.5">
              {WEEK.map((d) => (
                <div key={d}>
                  <Line className="h-4 justify-center" bar="w-3.5 h-2" />
                  <div className="mt-1.5 h-7.5 grid place-items-center">
                    <B className="size-6" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card p-0 grid grid-cols-[1fr_1fr]">
            {["w-16", "w-17"].map((w) => (
              <div key={w} className="p-(--pad-md) border-r border-r-border min-w-0">
                <Line className="h-5" bar={cn("h-2.5", w)} />
                <Line className="mt-0.5 h-9.75" bar="w-5 h-6.5" />
                <Line className="mt-0.5 h-4" bar="w-18 h-2" />
              </div>
            ))}
          </div>
          <div className="card p-(--pad-lg)">
            <Line className="h-5 mb-3" bar="w-17 h-2.5" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-start gap-2.5 w-full py-2.5 px-3 rounded-md bg-bg-subtle mb-1.5">
                <B className="size-3.5 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <Line className="h-4.75" bar="w-32 h-3" />
                  <Line className="h-4" bar="w-full h-2" />
                  <Line className="h-4.25" bar="w-2/5 h-2" />
                </div>
                <B className="size-3 mt-0.5 shrink-0" />
              </div>
            ))}
            <div className="flex gap-1.5 mt-2.5">
              <B className="flex-1 h-7.5" />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** A top-nav card header: the label, then a small ghost button's text. */
function LegacyHead({ button, bar }: { button: string; bar: string }) {
  return (
    <div className="flex justify-between items-center mb-3">
      <Line className="h-5" bar="w-16 h-2.5" />
      <Line className={cn("h-7.5 justify-end px-2.5", button)} bar={cn("h-2.5", bar)} />
    </div>
  );
}
