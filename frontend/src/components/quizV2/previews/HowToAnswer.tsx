"use client";

/**
 * The "How to answer" panel (Phase 3 step 4; spec §9.2).
 *
 * Opened by the `?` beside a question. It shows how THIS type is answered —
 * a looping scene plus the rule in a sentence — and nothing about the
 * question in front of the student, because a panel that drew on the real
 * item would be a hint with a different name (§9.2: hints are the ladder's,
 * and they cost mastery).
 *
 * **It never touches the answer.** The scene is drawn from the type alone
 * (and its variant, where the variant is answered differently). No payload,
 * no key, no stem: there is nothing here for a leak check to check, which
 * is the only way to be sure.
 *
 * **It stops for `prefers-reduced-motion`.** The scene then shows its final
 * frame — the answered state — which is the frame that actually teaches;
 * the motion is how you get there, not what you learn.
 */

import React from "react";

import { cn } from "@/lib/cn";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

import type { Preview, PreviewScene } from "./definitions";
import { previewFor } from "./definitions";

/** How long one frame holds. Slow enough to read, quick enough to loop. */
export const FRAME_MS = 900;

/** How many frames each scene has. Frame 0 is always "untouched". */
const FRAMES: Record<PreviewScene, number> = {
  "pick-one": 2,
  "pick-many": 3,
  "fill-gap": 3,
  write: 3,
  "drag-to-targets": 3,
  reorder: 3,
  bucket: 3,
  "select-spans": 3,
  "draw-curve": 3,
  "place-on-scale": 3,
  "number-and-unit": 3,
  "number-steps": 3,
  "pick-direction": 3,
  converse: 3,
  "rank-and-reason": 4,
};

export function frameCount(scene: PreviewScene): number {
  return FRAMES[scene] ?? 2;
}

/**
 * The frame to show at `tick`, looping.
 *
 * Exported because the loop is the part worth testing without a timer: a
 * scene that never reaches its last frame teaches nothing, and one that
 * never returns to its first cannot be watched twice.
 */
export function frameAt(scene: PreviewScene, tick: number): number {
  const count = frameCount(scene);
  return ((tick % count) + count) % count;
}

/** Drives the loop, or holds the end frame when motion is reduced. */
export function usePreviewFrame(scene: PreviewScene, playing = true): number {
  const reduced = usePrefersReducedMotion();
  const still = reduced || !playing;
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (still) return undefined;
    const id = window.setInterval(() => setTick((t) => t + 1), FRAME_MS);
    return () => window.clearInterval(id);
  }, [still, scene]);

  // Reduced motion lands on the LAST frame — the answered state. Starting at
  // frame 0 would show an empty question and never move off it.
  return still ? frameCount(scene) - 1 : frameAt(scene, tick);
}

// ── the scenes ─────────────────────────────────────────────────────────────
//
// Each is a small arrangement of the same three primitives: a row, a chip and
// a target. They are drawn with tokens and no colour of their own, so a
// preview in dark mode is the same preview.

function Row({
  children,
  active,
  lifted,
  filled,
}: {
  children?: React.ReactNode;
  active?: boolean;
  /** Being carried: the accent edge without the tint. The handoff keeps the
   *  two apart ("lift" and "sel"), because a row in the hand is not yet a
   *  choice made. */
  lifted?: boolean;
  filled?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-6 items-center gap-2 rounded-sm border px-2 text-xs transition-colors",
        active
          ? "border-accent bg-accent/10 text-text"
          : lifted
            ? "border-accent bg-bg-panel text-text"
            : filled
              ? "border-border bg-bg-panel text-text"
              : "border-border text-text-muted",
      )}
    >
      {children}
    </div>
  );
}

function Bar({ width }: { width: string }) {
  return (
    <span
      className="inline-block h-1.5 rounded-full bg-current opacity-40 transition-all"
      style={{ width }}
    />
  );
}

/**
 * One component per scene, in a lookup rather than a switch.
 *
 * A twenty-six-branch switch is one function the complexity ratchet is right
 * to refuse: these share nothing but their props, and a lookup makes adding
 * a scene a new entry instead of a longer function.
 */
type SceneProps = { frame: number };

function ScenePickOne({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {[0, 1, 2].map((i) => (
        <Row key={i} active={frame >= 1 && i === 1}>
          <Bar width={["70%", "52%", "60%"][i]} />
        </Row>
      ))}
    </div>
  );
}

function ScenePickMany({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {[0, 1, 2].map((i) => (
        <Row key={i} active={(frame >= 1 && i === 0) || (frame >= 2 && i === 2)}>
          <Bar width={["62%", "48%", "70%"][i]} />
        </Row>
      ))}
    </div>
  );
}

function SceneFillGap({ frame }: SceneProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
      <Bar width="34px" />
      <span
        className={cn(
          "inline-flex h-5 min-w-[46px] items-center justify-center rounded border px-1 transition-colors",
          frame >= 1
            ? "border-accent text-text"
            : "border-dashed border-border",
        )}
      >
        {frame >= 2 ? "answer" : frame >= 1 ? "|" : ""}
      </span>
      <Bar width="28px" />
      <Bar width="40px" />
    </div>
  );
}

function SceneWrite({ frame }: SceneProps) {
  return (
    <div className="flex h-[58px] flex-col gap-1.5 rounded-sm border border-border p-2 text-text-muted">
      <Bar width={frame >= 1 ? "80%" : "0%"} />
      <Bar width={frame >= 2 ? "62%" : "0%"} />
    </div>
  );
}

function SceneDragToTargets({ frame }: SceneProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex flex-col gap-1.5">
        {[0, 1].map((i) => (
          <Row key={i} filled={frame < 1 + i}>
            <Bar width="34px" />
          </Row>
        ))}
      </div>
      <span className="text-text-muted">→</span>
      <div className="flex flex-col gap-1.5">
        {[0, 1].map((i) => (
          <Row key={i} active={frame >= 1 + i}>
            <Bar width="34px" />
          </Row>
        ))}
      </div>
    </div>
  );
}

function SceneReorder({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {(frame === 0 ? [2, 0, 1] : frame === 1 ? [0, 2, 1] : [0, 1, 2]).map((n, i) => (
        <Row key={n} active={frame >= 2} filled>
          <span className="w-3 text-text-muted">{i + 1}</span>
          <Bar width={["56%", "44%", "64%"][n]} />
        </Row>
      ))}
    </div>
  );
}

function SceneBucket({ frame }: SceneProps) {
  return (
    <div className="flex gap-2">
      {[0, 1].map((b) => (
        <div
          key={b}
          className="flex h-[58px] flex-1 flex-col gap-1 rounded-sm border border-dashed border-border p-1.5"
        >
          {frame > b && (
            <Row active filled>
              <Bar width="70%" />
            </Row>
          )}
        </div>
      ))}
    </div>
  );
}

function SceneSelectSpans({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            "h-2 rounded-sm transition-colors",
            (frame >= 1 && i === 0) || (frame >= 2 && i === 2)
              ? "bg-accent/35"
              : "bg-border",
          )}
          style={{ width: ["92%", "76%", "84%"][i] }}
        />
      ))}
    </div>
  );
}

function SceneDrawCurve({ frame }: SceneProps) {
  return (
    <svg viewBox="0 0 120 56" className="h-[58px] w-full" aria-hidden="true">
      <path d="M10 48 L112 48 M10 48 L10 6" className="stroke-border" fill="none" strokeWidth="1.5" />
      <path
        d="M12 46 C 40 44, 56 30, 72 18 S 100 8, 110 8"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={1}
        className="stroke-accent transition-[stroke-dashoffset] duration-300 ease-linear"
        // Runtime: how much of the stroke this frame has drawn.
        style={{ strokeDashoffset: 1 - frame / (frameCount("draw-curve") - 1) }}
      />
    </svg>
  );
}

function ScenePlaceOnScale({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-3 pt-2">
      {[0, 1].map((i) => (
        <div key={i} className="relative h-1 rounded-full bg-border">
          <span
            className="absolute -top-1.5 h-4 w-4 rounded-full border border-accent bg-bg-panel transition-all duration-300"
            style={{ left: frame >= 1 + i ? (i ? "70%" : "28%") : "0%" }}
          />
        </div>
      ))}
    </div>
  );
}

function SceneNumberAndUnit({ frame }: SceneProps) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex h-7 min-w-[58px] items-center justify-center rounded-sm border border-border px-2 text-xs text-text">
        {frame >= 1 ? "9.8" : ""}
      </span>
      <span
        className={cn(
          "inline-flex h-7 items-center rounded-sm border px-2 text-xs",
          frame >= 2
            ? "border-accent text-text"
            : "border-border text-text-muted",
        )}
      >
        m/s²
      </span>
    </div>
  );
}

function SceneNumberSteps({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {[0, 1, 2].map((i) => (
        <Row key={i} filled={frame > i}>
          <span className="w-3 text-text-muted">{i + 1}</span>
          <Bar width="40%" />
          <span className="ml-auto text-text">{frame > i ? "✓" : ""}</span>
        </Row>
      ))}
    </div>
  );
}

function ScenePickDirection({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {[0, 1].map((i) => (
        <Row key={i} filled>
          <Bar width="38%" />
          <span className="ml-auto flex gap-1">
            {["↑", "–", "↓"].map((arrow, a) => (
              <span
                key={arrow}
                className={cn(
                  "inline-flex h-4 w-4 items-center justify-center rounded text-[10px]",
                  frame >= 1 + i && a === (i ? 2 : 0)
                    ? "bg-accent/15 text-text"
                    : "text-text-muted",
                )}
              >
                {arrow}
              </span>
            ))}
          </span>
        </Row>
      ))}
    </div>
  );
}

function SceneConverse({ frame }: SceneProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Row filled>
        <Bar width="64%" />
      </Row>
      {frame >= 1 && (
        <div className="flex justify-end">
          <Row active>
            <Bar width="46px" />
          </Row>
        </div>
      )}
      {frame >= 2 && (
        <Row filled>
          <Bar width="52%" />
        </Row>
      )}
    </div>
  );
}

/**
 * The handoff's `rank` preview (`qtype-previews.js`), beat for beat.
 *
 * Three rows beside the fixed places 1, 2 and 3. The third is picked up,
 * lands first while the other two step down one place, and then the reason
 * is written under the list. That last beat is what separates this from
 * `reorder`: the list is not the whole answer.
 *
 * Unlike `reorder`, nothing ends up highlighted. There the last frame is
 * the finished order; here a row is only lit while it is being carried, as
 * the handoff draws it, and the last frame is the written reason.
 *
 * The handoff's prompt line, its real item names and its moving pointer are
 * left out, as they are from every scene here (see `definitions.ts`).
 */
function SceneRankAndReason({ frame }: SceneProps) {
  // Row 2 is the one that moves. It is in the hand from the frame it is
  // picked up until the frame after it lands.
  const order = frame >= 2 ? [2, 0, 1] : [0, 1, 2];
  const carrying = frame === 1 || frame === 2;
  return (
    <div className="flex flex-col gap-1.5">
      {order.map((n, place) => (
        <div key={n} className="flex items-center gap-2 text-xs">
          <span className="w-3 text-center text-text-muted">{place + 1}</span>
          <div className="flex-1">
            <Row lifted={carrying && n === 2} filled>
              <Bar width={["38%", "66%", "50%"][n]} />
            </Row>
          </div>
        </div>
      ))}
      <div className="flex h-4 items-center gap-2 text-xs text-text-dim">
        {frame >= 3 && <span className="whitespace-nowrap">Why first?</span>}
        <Bar width={frame >= 3 ? "52%" : "0%"} />
      </div>
    </div>
  );
}

const SCENES: Record<PreviewScene, (p: SceneProps) => React.ReactElement> = {
  "pick-one": ScenePickOne,
  "pick-many": ScenePickMany,
  "fill-gap": SceneFillGap,
  "write": SceneWrite,
  "drag-to-targets": SceneDragToTargets,
  "reorder": SceneReorder,
  "bucket": SceneBucket,
  "select-spans": SceneSelectSpans,
  "draw-curve": SceneDrawCurve,
  "place-on-scale": ScenePlaceOnScale,
  "number-and-unit": SceneNumberAndUnit,
  "number-steps": SceneNumberSteps,
  "pick-direction": ScenePickDirection,
  "converse": SceneConverse,
  "rank-and-reason": SceneRankAndReason,
};

function Scene({ scene, frame }: { scene: PreviewScene; frame: number }) {
  const Painted = SCENES[scene];
  return Painted ? <Painted frame={frame} /> : null;
}

export function HowToAnswerScene({
  preview,
  playing = true,
}: {
  preview: Preview;
  playing?: boolean;
}) {
  const frame = usePreviewFrame(preview.scene, playing);
  return (
    <div
      className="rounded-md border border-border bg-bg-panel p-3"
      data-testid="quiz-v2-preview-scene"
      data-frame={frame}
      // Decorative: the caption below says what it shows, and a screen
      // reader narrating two moving bars would be noise.
      aria-hidden="true"
    >
      <Scene scene={preview.scene} frame={frame} />
    </div>
  );
}

export function HowToAnswer({
  type,
  variant,
  typeName,
  playing = true,
  className,
}: {
  type: string;
  /** The item's catalog variant (`sequence.rank`), where it has one. Still
   *  the type and nothing of the question: two items of one variant get the
   *  same panel. */
  variant?: string | null;
  /** The catalog's display name ("Multiple choice"). */
  typeName?: string;
  playing?: boolean;
  className?: string;
}) {
  const preview = previewFor(type, variant);
  if (!preview) {
    // A type with no preview is a bug, not a crash: the question still works
    // and the panel says the one thing that is always true.
    return (
      <div className={cn("text-sm text-text-muted", className)} data-testid="quiz-v2-type-preview">
        Answer in the space provided, then press Check.
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)} data-testid="quiz-v2-type-preview">
      {typeName && (
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">{typeName}</p>
      )}
      <HowToAnswerScene preview={preview} playing={playing} />
      <p className="text-sm text-text">{preview.caption}</p>
      <p className="text-xs text-text-muted">{preview.answered}</p>
      {preview.partial && <p className="text-xs text-text-muted">{preview.partial}</p>}
    </div>
  );
}
