"use client";

/**
 * Position (spec §4.21).
 *
 * A track in a 230px panel, one pin per marker. The pins are this type's
 * own (a `Button` cannot be dragged along a track), in the app's button
 * shape and the shared tones. A pin is dragged along the
 * track with a pointer, and every marker also has a native range input that is
 * visually hidden but is the keyboard path (arrows, Home and End): focusing it
 * rings the pin. The two call the same `set`, so what is sent is the same
 * fractions in `positions` however a marker was moved.
 *
 * - **checking and try again** (`locked`, no `result`): pins and inputs stop
 *   responding, the markers stay where they were left, nothing is marked;
 * - **final** (`result`): each pin is green with a check when its place in the
 *   order is the key's, coral with a cross when it is not. Where the key
 *   carries exact values, a wrong marker also gets a dashed ghost at the right
 *   place.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { VerdictBadge, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { TONE, isFinal, keyIndices, ranksOf } from "./TypeDTone";

/** The panel's own geometry (the frame's 1000x230): pins hang from a row 46px
 *  apart, down to the track's dots. */
const PIN_TOP = 14;
const PIN_STEP = 46;
const PILL_H = 40;
const DOT_Y = 154;
const DOT_SIZE = 8;
const TRACK_TOP = 180;
const SCALE_TOP = 198;
/** The track runs 40..960 of the 1000px panel. */
const TRACK_PAD = 0.04;

function leftOf(value: number): string {
  return `${(TRACK_PAD + value * (1 - 2 * TRACK_PAD)) * 100}%`;
}

export function PositionQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const scale = asRecord(payload.scale);
  const markers = asArray(payload.markers).map((m) => String(m ?? ""));
  const positions = asArray(draft?.positions).map((n) => Number(n));
  const final = isFinal(result);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = React.useState<number | null>(null);

  const placedAt = (i: number) => Number.isFinite(positions[i]) && positions[i] >= 0;

  const set = (index: number, value: number) => {
    if (locked) return;
    const next = markers.map((_m, i) => (i === index ? value : (positions[i] ?? -1)));
    onDraft({ positions: next });
  };

  /** The marker under the pointer, as a fraction of the track. */
  const drag = (index: number, e: React.PointerEvent) => {
    const box = panelRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const f = (e.clientX - box.left) / box.width;
    const v = (f - TRACK_PAD) / (1 - 2 * TRACK_PAD);
    // Hundredths, as the slider's own step: this is what is sent.
    set(index, Math.round(Math.min(1, Math.max(0, v)) * 100) / 100);
  };

  // Where each marker stands in the student's order, and in the key's.
  const studentRank = ranksOf(markers.map((_m, i) => (placedAt(i) ? positions[i] : 0.5)));
  const keyOrder = final ? keyIndices(result?.key?.order) : null;
  const keyValues = final ? asArray(result?.key?.values).map(Number) : [];
  const goodOf = (i: number): boolean | null => {
    if (!final) return null;
    if (result?.outcome === "correct") return true;
    return keyOrder ? keyOrder.indexOf(i) === studentRank[i] : null;
  };

  return (
    <div
      className="flex flex-col gap-4"
      data-testid="quiz-v2-position"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div ref={panelRef} className="relative h-57.5 w-full rounded-lg bg-bg-subtle">
        <div
          className="absolute inset-x-[4%] h-2 rounded-full bg-linear-to-r from-sap-100 to-sap-600"
          style={{ top: TRACK_TOP }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-x-[4%] flex justify-between text-md text-text-muted"
          style={{ top: SCALE_TOP }}
        >
          <span>{String(scale.min_label ?? "Low")}</span>
          <span>{String(scale.max_label ?? "High")}</span>
        </div>
        {markers.map((marker, index) => {
          const placed = placedAt(index);
          // An unplaced marker waits at an even spread, outlined, so the panel
          // reads as a set of pins to move rather than an empty track.
          const value = placed ? positions[index] : (index + 1) / (markers.length + 1);
          const good = goodOf(index);
          const top = PIN_TOP + index * PIN_STEP;
          const ghost = good === false && Number.isFinite(keyValues[index]) ? keyValues[index] : null;
          return (
            <React.Fragment key={index}>
              {ghost !== null && (
                <span
                  className="absolute inline-flex h-10 -translate-x-1/2 items-center rounded-sm border border-dashed border-positive px-3 text-md font-medium whitespace-nowrap text-text-dim"
                  style={{ left: leftOf(ghost), top }}
                  data-testid={`quiz-v2-position-ghost-${index}`}
                >
                  {marker}
                </span>
              )}
              <div
                className="group absolute flex -translate-x-1/2 flex-col items-center"
                style={{ left: leftOf(value), top }}
                data-testid={`quiz-v2-position-pin-${index}`}
                data-state={good === true ? "right" : good === false ? "wrong" : placed ? "placed" : "unplaced"}
              >
                <span
                  onPointerDown={(e) => {
                    if (locked) return;
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDragging(index);
                    drag(index, e);
                  }}
                  onPointerMove={(e) => dragging === index && drag(index, e)}
                  onPointerUp={() => setDragging(null)}
                  onPointerCancel={() => setDragging(null)}
                  className={cn(
                    "inline-flex touch-none items-center gap-2 rounded-sm border px-3 text-md font-medium whitespace-nowrap text-text select-none",
                    "group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-accent",
                    q.raisedSm,
                    locked ? "cursor-default" : dragging === index ? "cursor-grabbing" : "cursor-grab",
                    good === true
                      ? TONE.right
                      : good === false
                        ? TONE.wrong
                        : dragging === index
                          ? TONE.sel
                          : TONE.plain,
                    // Not yet placed: a dashed outline and a quieter ink,
                    // never a fade.
                    !placed && !final && "border-dashed text-text-dim",
                  )}
                  // Runtime: the pill's height is the geometry the stem hangs from.
                  style={{ height: PILL_H }}
                >
                  {marker}
                  {!placed && !final && (
                    <span aria-hidden="true" className="text-text-muted">
                      —
                    </span>
                  )}
                  {good !== null && <VerdictBadge verdict={good ? "correct" : "wrong"} size={22} />}
                </span>
                <span
                  className="w-0.5 bg-text-dim"
                  style={{ height: DOT_Y - top - PILL_H }}
                  aria-hidden="true"
                />
                <span
                  className="rounded-full bg-text"
                  style={{ width: DOT_SIZE, height: DOT_SIZE }}
                  aria-hidden="true"
                />
                {/* A slider is a native keyboard control (A135): arrows move
                    it, Home and End jump to the ends. Hidden, not removed. */}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={placed ? Math.round(value * 100) : 50}
                  onChange={(e) => set(index, Number(e.target.value) / 100)}
                  disabled={locked}
                  aria-label={`${marker} on the scale`}
                  className="sr-only"
                  data-testid={`quiz-v2-position-${index}`}
                />
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

export function positionAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const markers = asArray(payload.markers);
  if (markers.length === 0) return false;
  const positions = asArray(draft?.positions).map((n) => Number(n));
  // Every marker MOVED, not merely present: a slider sitting at its default
  // is a marker the student has not placed, and counting it would submit
  // "all exactly in the middle" as a considered answer.
  return markers.every((_m, i) => Number.isFinite(positions[i]) && positions[i] >= 0);
}
