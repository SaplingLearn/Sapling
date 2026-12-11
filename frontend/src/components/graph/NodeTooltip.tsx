"use client";

import React from "react";
import type { GraphNode } from "@/lib/data";
import styles from "./graph.module.css";
import { skillPercentOf } from "@/lib/levels";

/** How far the hover card sits below and right of the pointer, in px. */
export const TOOLTIP_OFFSET = 14;

/**
 * The hover tooltip: name, course, mastery bar, tier and last studied. Its
 * position is seeded from `pos` when it mounts; pointer moves then write it
 * directly (see `tooltipRef`).
 */
export function renderTooltip(
  hovered: GraphNode,
  ref: React.RefObject<HTMLDivElement | null>,
  pos: { x: number; y: number },
  color: string,
  mastery: number,
) {
  return (
    <div
      ref={ref}
      className={styles.tooltip}
      // Seeded here, then moved by direct writes on pointer-move; the mark
      // colour and mastery feed the module's dot and bar.
      style={
        {
          left: pos.x + TOOLTIP_OFFSET,
          top: pos.y + TOOLTIP_OFFSET,
          "--tip-color": color,
          "--tip-mastery": mastery,
        } as React.CSSProperties
      }
    >
      <div className={styles.tipName}>{hovered.name}</div>
      <div className={styles.tipCourse}>
        <span className={styles.tipDot} />
        {hovered.is_subject_root ? "Course" : hovered.subject}
      </div>
      <div className={styles.tipMastery}>
        <div className={styles.tipMasteryHead}>
          <span>{hovered.is_subject_root ? "Avg. mastery" : "Mastery"}</span>
          <span className={`mono ${styles.tipValue}`}>
            {skillPercentOf(mastery)}%
          </span>
        </div>
        <div className={styles.tipTrack}>
          <div className={styles.tipFill} />
        </div>
      </div>
      {!hovered.is_subject_root && (
        <div className={styles.tipTier}>
          {hovered.mastery_tier}
          {hovered.last_studied_at && <> · {hovered.last_studied_at}</>}
        </div>
      )}
    </div>
  );
}
