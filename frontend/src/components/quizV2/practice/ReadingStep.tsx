"use client";

/**
 * 8.3: `pe-reading`. The agent reading the files.
 *
 * **Reading is one request, not a poll** (`PracticePane`), so this screen
 * cannot know how far along the read is. The prototype draws a 62% bar and
 * per-step details ("9 pages", "18 + 8 found"); those are numbers nothing
 * here has, and a bar that crept on a timer would be a made-up one. The
 * steps are drawn as they are named, with the one the read starts with
 * working and the others waiting, and no percentage.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";

/** Three sheets, fanned (`p.pages`): the third one is being scanned. */
const PAGES = [
  { x: 40, y: 60, rot: -6, scan: false, lit: 4 },
  { x: 120, y: 30, rot: 3, scan: false, lit: 4 },
  { x: 190, y: 80, rot: -1, scan: true, lit: 2 },
];

/** The scan line sweeping down the third sheet (`pe-scan`, 1.8s alternate). */
function ScanLine() {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const run = el.animate([{ top: "6%" }, { top: "92%" }], {
      duration: 1800,
      iterations: Infinity,
      direction: "alternate",
      easing: "ease-in-out",
    });
    return () => run.cancel();
  }, []);
  return (
    <span
      ref={ref}
      data-testid="quiz-v2-practice-scan"
      className="absolute inset-x-0 top-[6%] h-0.75 bg-sap-300 shadow-[0_0_14px_var(--sap-300)]"
    />
  );
}

export function ReadingStep({
  fileCount,
  courseLabel,
}: {
  fileCount: number;
  courseLabel?: string | null;
}) {
  const steps = [
    fileCount === 1 ? "Reading 1 file" : `Reading ${fileCount} files`,
    "Finding the questions",
    courseLabel ? `Matching to ${courseLabel} concepts` : "Matching to your concepts",
    "Learning each question's style and points",
  ];
  return (
    <div
      className="grid min-h-110 grid-cols-[420px_minmax(0,560px)] items-center justify-center gap-18"
      data-testid="quiz-v2-practice-reading"
      aria-busy="true"
    >
      <div aria-hidden="true" className="relative h-105">
        {PAGES.map((page, i) => (
          <div
            key={i}
            className="absolute flex h-75 w-57.5 flex-col gap-2.25 overflow-hidden rounded-sm bg-bg-panel px-5 py-5.5 shadow-[0_10px_30px_rgb(25_37_11/0.14)]"
            // Runtime: where each sheet of the fan sits.
            style={{ left: page.x, top: page.y, transform: `rotate(${page.rot}deg)` }}
          >
            <span className="h-2 w-3/5 rounded-xs bg-border-strong" />
            {[0, 1, 2, 3].map((block) => (
              <div
                key={block}
                className={cn(
                  "flex flex-col gap-1.25 rounded-xs border-[1.5px] p-1.75",
                  block < page.lit ? "border-sap-300 bg-accent-soft" : "border-transparent",
                )}
              >
                <span className="h-1.25 w-[90%] rounded-xs bg-border" />
                <span className="h-1.25 w-[70%] rounded-xs bg-border" />
              </div>
            ))}
            {page.scan && <ScanLine />}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-6.5">
        <h2 className="m-0 font-serif text-[38px] leading-tight font-medium tracking-[-0.01em]">
          Reading your files
        </h2>
        <ol
          aria-label="Reading steps"
          className="m-0 flex list-none flex-col border-t border-border p-0"
        >
          {steps.map((label, i) => {
            const active = i === 0;
            return (
              <li
                key={label}
                data-testid={`quiz-v2-practice-reading-step-${i + 1}`}
                data-state={active ? "active" : "pending"}
                className={cn(
                  "flex items-center gap-4 border-b border-border py-3.75",
                  !active && "opacity-50",
                )}
              >
                <span className="grid size-7 shrink-0 place-items-center">
                  {active ? (
                    <span
                      className={cn("size-6 rounded-full border-3 border-sap-100 border-t-sap-600", s.spin)}
                    />
                  ) : (
                    <span className="size-5.5 rounded-full border-2 border-border-strong" />
                  )}
                </span>
                <span className={cn("flex-1 text-xl", active ? "font-semibold" : "font-normal")}>
                  {label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
