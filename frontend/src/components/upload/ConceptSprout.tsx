"use client";
/**
 * ConceptSprout: the upload dialog's small tree. The course sits in the
 * middle, and each file's concepts grow out of it as the file finishes: the
 * link draws, the mark pops in, the name fades up.
 *
 * A picture of what the upload just did, not a second graph: fixed positions
 * (`lib/upload/sprout`), no simulation, no interaction. The marks are the
 * tree's own hand-drawn outline (`lib/graph/blobShape`) in the course's
 * colour. Their shape is seeded by the concept's name, because the upload's
 * result carries names and no node ids, so a mark here is not the exact
 * outline the same concept has on the dashboard.
 *
 * It shows the first `SPROUT_CAPACITY` concepts and counts the rest in the
 * caption. While files are still being read the empty leaf positions breathe,
 * so the canvas is never a blank box.
 */
import React from "react";

import { nodeBlobPathAt, wobbleFor } from "@/lib/graph/blobShape";
import { shadeFor, truncateLabel } from "@/lib/graph/nodeStyle";
import {
  BUD_RADIUS,
  LEAF_COUNT,
  LEAF_RADIUS,
  ROOT_RADIUS,
  SPROUT_CAPACITY,
  SPROUT_CENTRE,
  SPROUT_HEIGHT,
  SPROUT_SLOTS,
  SPROUT_WIDTH,
  linkFor,
  type SproutConcept,
} from "@/lib/upload/sprout";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { cn } from "@/lib/cn";

import styles from "./ConceptSprout.module.css";

/** A course with no colour of its own. */
export const FALLBACK_COLOR = "var(--brand-forest-bright)";
/** The gap between one concept starting to grow and the next. */
const STAGGER_MS = 130;
/** A leaf's caption has more room than a label in the tree (18). */
const LABEL_MAX = 24;
/** Baseline offsets of a leaf's caption from its centre. */
const LABEL_ABOVE = LEAF_RADIUS + 7;
const LABEL_BELOW = LEAF_RADIUS + 15;

export interface ConceptSproutProps {
  /** The course the files went to, e.g. "CS 131". */
  courseLabel: string;
  /** Seeds the centre mark's outline. */
  courseId: string;
  courseColor: string | null;
  /** From `sproutConcepts`: stable order, appended to as files finish. */
  concepts: SproutConcept[];
  /** A file is still being read. */
  active: boolean;
  /** A concept already here was met again: its mark answers, once per `times`. */
  answer?: { key: string; times: number } | null;
  testid?: string;
}

/** Counts up to `target` one step per `stepMs`, so the number tracks the marks. */
function useCountUp(target: number, stepMs: number, instant: boolean): number {
  const [shown, setShown] = React.useState(target);
  React.useEffect(() => {
    if (instant || shown >= target) {
      if (shown !== target) setShown(target);
      return;
    }
    const t = setTimeout(() => setShown(n => Math.min(target, n + 1)), stepMs);
    return () => clearTimeout(t);
  }, [target, shown, stepMs, instant]);
  return Math.min(shown, target);
}

function caption(count: number, total: number, courseLabel: string, active: boolean): string {
  if (total === 0) {
    return active
      ? `Concepts grow onto your ${courseLabel} tree as each file is read.`
      : `No concepts were added to your ${courseLabel} tree.`;
  }
  const noun = count === 1 ? "concept" : "concepts";
  return `${count} ${noun} linked to your ${courseLabel} tree`;
}

export function ConceptSprout({
  courseLabel, courseId, courseColor, concepts, active, answer, testid,
}: ConceptSproutProps) {
  const reducedMotion = usePrefersReducedMotion();
  const color = courseColor || FALLBACK_COLOR;
  const drawn = concepts.slice(0, SPROUT_CAPACITY);
  const batches = concepts.length ? concepts[concepts.length - 1].batch + 1 : 0;
  const count = useCountUp(concepts.length, STAGGER_MS, reducedMotion);

  const names = drawn.slice(0, LEAF_COUNT).map(c => c.name).join(", ");
  const label = concepts.length
    ? `${concepts.length} concepts linked to ${courseLabel}: ${names}${concepts.length > LEAF_COUNT ? " and more" : ""}`
    : `Your ${courseLabel} tree, waiting for concepts`;

  return (
    <figure className={styles.sprout} data-testid={testid} data-active={active ? "1" : "0"}>
      <svg
        className={styles.canvas}
        viewBox={`0 0 ${SPROUT_WIDTH} ${SPROUT_HEIGHT}`}
        role="img"
        aria-label={label}
      >
        {active && (
          <g className={styles.ripples} aria-hidden="true">
            <circle cx={SPROUT_CENTRE.x} cy={SPROUT_CENTRE.y} r={ROOT_RADIUS} stroke={color} />
            <circle cx={SPROUT_CENTRE.x} cy={SPROUT_CENTRE.y} r={ROOT_RADIUS} stroke={color} />
          </g>
        )}

        {active && SPROUT_SLOTS.slice(drawn.length, LEAF_COUNT).map((slot, i) => (
          <circle
            key={`socket-${drawn.length + i}`}
            className={styles.socket}
            cx={slot.x}
            cy={slot.y}
            r={LEAF_RADIUS - 1}
            stroke={color}
            style={{ animationDelay: `${(drawn.length + i) * 180}ms` }}
          />
        ))}

        {drawn.map((concept, i) => {
          const slot = SPROUT_SLOTS[i];
          const link = linkFor(slot);
          const leaf = slot.kind === "leaf";
          const r = leaf ? LEAF_RADIUS : BUD_RADIUS;
          return (
            <g
              key={concept.key}
              className={cn(styles.concept, leaf ? styles.leaf : styles.bud)}
              style={{ "--sprout-delay": `${concept.order * STAGGER_MS}ms` } as React.CSSProperties}
              data-testid={testid ? `${testid}-concept` : undefined}
            >
              <path
                className={styles.link}
                d={`M${link.x1.toFixed(1)} ${link.y1.toFixed(1)}L${link.x2.toFixed(1)} ${link.y2.toFixed(1)}`}
                pathLength={1}
                stroke={color}
              />
              {answer?.key === concept.key && (
                <circle key={answer.times} className={styles.answer} cx={slot.x} cy={slot.y} r={r} stroke={color} />
              )}
              <path
                className={styles.mark}
                d={nodeBlobPathAt(concept.key, r, wobbleFor(r), slot.x, slot.y)}
                fill={shadeFor(color, concept.key)}
              >
                <title>{concept.name}</title>
              </path>
              {slot.label && (
                <text
                  className={styles.name}
                  x={slot.x}
                  y={slot.y + (slot.label === "above" ? -LABEL_ABOVE : LABEL_BELOW)}
                  textAnchor="middle"
                >
                  {truncateLabel(concept.name, LABEL_MAX)}
                </text>
              )}
            </g>
          );
        })}

        {/* Re-keyed per finished file, so the centre swells as each one lands. */}
        <path
          key={batches}
          className={cn(styles.root, batches > 0 && styles.swell)}
          d={nodeBlobPathAt(courseId, ROOT_RADIUS, wobbleFor(ROOT_RADIUS), SPROUT_CENTRE.x, SPROUT_CENTRE.y)}
          fill={color}
        />
      </svg>

      <figcaption className={styles.caption} aria-live="polite">
        <span data-testid={testid ? `${testid}-caption` : undefined}>
          {caption(count, concepts.length, courseLabel, active)}
        </span>
        {concepts.length > SPROUT_CAPACITY && (
          <span className={styles.more}>
            Showing {SPROUT_CAPACITY}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
