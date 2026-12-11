"use client";

/**
 * The cockpit: Graph Mode's panels lean in round the map (build spec U3, M2,
 * "Screen sizes"). Each corner gets its own 1440×900 box pinned to that
 * corner, with the vanishing point where the prototype has it (720, 450 in
 * the box), so a panel leans exactly as it does at 1440×900 on any screen.
 *
 * `useStage` writes the spring (`--px --py --pz --rx --ry`) and the panel's
 * own hover (`--h-<key>`) on each panel itself (`tiltRef`), on a frame where
 * they changed; the classes here only read them.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { tiltRef, type PaneKey } from "./useStage";

export type CornerKey = "top-left" | "bottom-left" | "top-right" | "bottom-right" | "bottom-centre";

const CORNER_AT: Record<CornerKey, string> = {
  "top-left": "left-0 top-0",
  "bottom-left": "left-0 bottom-0",
  "top-right": "right-0 top-0",
  "bottom-right": "right-0 bottom-0",
  "bottom-centre": "left-1/2 bottom-0 -ml-180",
};

export function Corner({ at, children }: { at: CornerKey; children: React.ReactNode }) {
  return (
    <div
      data-corner={at}
      className={cn("pointer-events-none absolute h-225 w-360 perspective-origin-center perspective-(--gm-perspective)", CORNER_AT[at])}
    >
      {children}
    </div>
  );
}

/** The spring, scaled by the panel's depth, plus its base lean, less its hover. */
const LEAN =
  "[transform:translate3d(calc(var(--px,0)*var(--d)*var(--gm-px)),calc(var(--py,0)*var(--d)*var(--gm-px)),calc(var(--pz,0)*var(--d)*var(--gm-px)))_rotateX(calc((var(--rx,0)*var(--d)*1deg_+_var(--bx))*(1_-_var(--h,0))))_rotateY(calc((var(--ry,0)*var(--d)*1deg_+_var(--by))*(1_-_var(--h,0))))]";

const SIDE = {
  left: "origin-left [--bx:0deg] [--by:7deg]",
  right: "origin-right [--bx:0deg] [--by:-7deg]",
  bottom: "origin-bottom [--bx:10deg] [--by:0deg]",
} as const;

/** Panels enter: opacity .6s, 18px up over .9s (M1). Reduced motion: a .15s fade. */
const ENTER =
  "pointer-events-none translate-y-4.5 opacity-0 transition-[opacity,translate] duration-[var(--dur-slower),var(--gm-rise)] ease-(--ease-out) data-[on=true]:pointer-events-auto data-[on=true]:translate-y-0 data-[on=true]:opacity-100 motion-reduce:translate-y-0 motion-reduce:duration-150";

export const FOG = "rounded-[--spacing(6)] bg-gm-fog shadow-gm-fog [text-shadow:var(--gm-text-halo-lg)]";
export const GLASS = "rounded-[--spacing(4.5)] border border-gm-line bg-gm-glass shadow-gm-card backdrop-blur-md";
/** A panel's one-line form. */
export const MINI = "absolute flex items-center gap-2.5 rounded-[--spacing(3.5)] py-1.25 pl-3.5 pr-1.25";
/** A panel heading: 11px, 700, wide caps. */
export const HEADING = "m-0 whitespace-nowrap text-xs font-bold uppercase tracking-[.07em] text-text-muted";

type PaneProps = {
  as?: "section" | "div" | "aside";
  pane: PaneKey;
  side: keyof typeof SIDE;
  /** Depth in the shared space: further panels sway more. */
  depth: number;
  /** Seconds before it enters. */
  delay?: number;
  on: boolean;
  onHover: (key: PaneKey | null) => void;
  className?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "className" | "children">;

/** One leaning panel. */
export function Pane({ as: Tag = "div", pane, side, depth, delay = 0, on, onHover, className, children, ...rest }: PaneProps) {
  return (
    <Tag
      {...rest}
      ref={tiltRef(pane)}
      data-on={on}
      onPointerEnter={() => onHover(pane)}
      onPointerLeave={() => onHover(null)}
      style={{ "--d": depth, "--h": `var(--h-${pane}, 0)`, transitionDelay: `${delay}s` } as React.CSSProperties}
      className={cn(LEAN, SIDE[side], ENTER, "text-text", className)}
    >
      {children}
    </Tag>
  );
}

const SHRINK = "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7";
const GROW = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";

export function PathIcon({ d, size = 13, width = 2.3, className }: { d: string; size?: number; width?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  );
}

/** A 26px quiet button: compress, open, close. */
export const SMALL_BUTTON =
  "grid size-6.5 flex-none cursor-pointer place-items-center rounded-[--spacing(1.75)] border-0 bg-transparent text-text-muted hover:bg-ink-700/7 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright";

/** The compress / open button in a panel's corner. */
export function FoldButton({ folded, name, onClick }: { folded: boolean; name: string; onClick: () => void }) {
  return (
    <button data-testid="graph-mode-fold" type="button" aria-label={`${folded ? "Open" : "Compress"} ${name}`} title={folded ? "Open" : "Compress"} onClick={onClick} className={SMALL_BUTTON}>
      <PathIcon d={folded ? GROW : SHRINK} />
    </button>
  );
}

/** The 30px round arrow at the end of a lens row. */
export function GoButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button data-testid="graph-mode-row-go"
      type="button"
      aria-label={label}
      title={title}
      onClick={onClick}
      className="grid size-7.5 flex-none cursor-pointer place-items-center rounded-full border border-gm-line bg-transparent p-0 text-text-dim transition-colors duration-200 hover:border-brand-forest hover:bg-brand-forest hover:text-white focus-visible:border-brand-forest focus-visible:bg-brand-forest focus-visible:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright group-hover:border-brand-forest group-hover:bg-brand-forest group-hover:text-white"
    >
      <PathIcon d="M5 12h14M13 6l6 6-6 6" width={2.4} />
    </button>
  );
}
