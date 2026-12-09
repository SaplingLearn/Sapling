"use client";

/**
 * Position (spec §4.21).
 *
 * One board, one row per marker: the marker's name, and under it a track
 * with a pin on it. Every track is the same scale, so the pins line up down
 * the board and the order the student has put them in can be read at a
 * glance. A row per marker rather than every pin on one track, because the
 * names are sentences ("After meiosis II") and on one track they sat on top
 * of each other and ran off the edge of a phone.
 *
 * A pin is dragged along its track with a pointer, and every marker also has
 * a native range input that is visually hidden but is the keyboard path
 * (arrows, Home and End): focusing it rings the pin. The two call the same
 * `set`, so what is sent is the same fractions in `positions` however a
 * marker was moved.
 *
 * - **checking and try again** (`locked`, no `result`): pins and inputs stop
 *   responding, the markers stay where they were left, nothing is marked;
 * - **final** (`result`): each pin is green with a check when its place in the
 *   order is the key's, coral with a cross when it is not. Where the key
 *   carries exact values, a wrong marker also gets a dashed ghost at the right
 *   place, and the right order is listed under the board.
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { EdgeBox, Instruction, Note, Reveal, RevealList, TypeRoot } from "./shared";
import { DOT_TONE, MarkSlot, isFinal, keyIndices, ranksOf, type Verdict } from "./tone";

/** A fraction of the track as the `left` of something on it. */
const leftOf = (value: number) => `${value * 100}%`;

function Track({
  index,
  marker,
  value,
  placed,
  verdict,
  ghost,
  locked,
  onSet,
}: {
  index: number;
  marker: string;
  /** Where the pin is drawn, 0..1. */
  value: number;
  placed: boolean;
  verdict: Verdict | null;
  /** Where the key puts this marker, for a wrong one. */
  ghost: number | null;
  locked: boolean;
  onSet: (value: number) => void;
}) {
  const [dragging, setDragging] = React.useState(false);

  /** The pointer as a fraction of the rail. Hundredths, as the slider's own
   *  step: this is what is sent. */
  const follow = (e: React.PointerEvent<HTMLDivElement>) => {
    const rail = e.currentTarget.firstElementChild?.getBoundingClientRect();
    if (!rail || rail.width === 0) return;
    const fraction = (e.clientX - rail.left) / rail.width;
    onSet(Math.round(Math.min(1, Math.max(0, fraction)) * 100) / 100);
  };

  return (
    <div
      className="group flex flex-col gap-1"
      data-testid={`quiz-v2-position-pin-${index}`}
      data-state={verdict ?? (placed ? "placed" : "unplaced")}
    >
      <div className="flex min-h-5.5 items-center justify-between gap-2">
        <span className="min-w-0 text-base text-text">{marker}</span>
        {verdict ? <MarkSlot verdict={verdict} /> : !placed && <Note>Not placed</Note>}
      </div>
      {/* 32px tall, so the whole row is the pin's handle. */}
      <div
        onPointerDown={(e) => {
          if (locked) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDragging(true);
          follow(e);
        }}
        onPointerMove={(e) => dragging && follow(e)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        className={cn(
          "relative h-8 touch-pan-y select-none",
          locked ? "cursor-default" : dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        data-testid={`quiz-v2-position-track-${index}`}
      >
        {/* The rail: inset by half a pin, so a pin at either end stays on
            the board. Everything on the track is placed against it. */}
        <div className="absolute inset-x-3 inset-y-0">
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border-strong"
          />
          {ghost !== null && (
            <span
              className="absolute top-1/2 size-6 -translate-1/2 rounded-full border-2 border-dashed border-positive"
              // Runtime: the key's own place on the scale.
              style={{ left: leftOf(ghost) }}
              data-testid={`quiz-v2-position-ghost-${index}`}
            >
              <span className="sr-only">{marker} belongs here</span>
            </span>
          )}
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1/2 size-6 -translate-1/2 rounded-full border-2 transition-colors",
              "group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-accent",
              verdict
                ? DOT_TONE[verdict]
                : placed
                  ? "border-accent bg-accent"
                  : // Not yet placed: a dashed outline, never a fade.
                    "border-dashed border-border-strong bg-bg-panel",
            )}
            // Runtime: where the student put it.
            style={{ left: leftOf(value) }}
          />
        </div>
        {/* A slider is a native keyboard control (A135): arrows move it,
            Home and End jump to the ends. Hidden, not removed. */}
        <input
          type="range"
          min={0}
          max={100}
          value={placed ? Math.round(value * 100) : 50}
          onChange={(e) => onSet(Number(e.target.value) / 100)}
          disabled={locked}
          aria-label={`${marker} on the scale`}
          className="sr-only"
          data-testid={`quiz-v2-position-${index}`}
        />
      </div>
    </div>
  );
}

export function PositionQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const scale = asRecord(payload.scale);
  const low = String(scale.min_label ?? "Low");
  const high = String(scale.max_label ?? "High");
  const markers = asArray(payload.markers).map((m) => String(m ?? ""));
  const positions = asArray(draft?.positions).map((n) => Number(n));
  const final = isFinal(result);

  const placedAt = (i: number) => Number.isFinite(positions[i]) && positions[i] >= 0;

  const set = (index: number, value: number) => {
    if (locked) return;
    const next = markers.map((_m, i) => (i === index ? value : (positions[i] ?? -1)));
    onDraft({ positions: next });
  };

  // Where each marker stands in the student's order, and in the key's.
  const studentRank = ranksOf(markers.map((_m, i) => (placedAt(i) ? positions[i] : 0.5)));
  const keyOrder = final ? keyIndices(result?.key?.order) : null;
  const keyValues = final ? asArray(result?.key?.values).map(Number) : [];
  const allRight = final && result?.outcome === "correct";
  const verdictOf = (i: number): Verdict | null => {
    if (!final) return null;
    if (allRight) return "right";
    return keyOrder ? (keyOrder.indexOf(i) === studentRank[i] ? "right" : "wrong") : null;
  };

  return (
    <TypeRoot testid="quiz-v2-position" locked={locked} final={final}>
      <Instruction>
        Place every marker on the scale. Drag a marker along its line, or focus it and use the arrow keys.
      </Instruction>
      <EdgeBox className="flex flex-col gap-3">
        <div className="flex justify-between gap-3 px-3">
          <Note>{low}</Note>
          <Note className="text-right">{high}</Note>
        </div>
        {markers.map((marker, index) => {
          const verdict = verdictOf(index);
          return (
            <Track
              key={index}
              index={index}
              marker={marker}
              // An unplaced marker waits in the middle, outlined.
              value={placedAt(index) ? positions[index] : 0.5}
              placed={placedAt(index)}
              verdict={verdict}
              ghost={verdict === "wrong" && Number.isFinite(keyValues[index]) ? keyValues[index] : null}
              locked={Boolean(locked)}
              onSet={(value) => set(index, value)}
            />
          );
        })}
      </EdgeBox>
      {final && !allRight && keyOrder && (
        <Reveal label={`Correct order, from “${low}” to “${high}”`} testid="quiz-v2-position-answer">
          <RevealList ordered>
            {keyOrder.map((marker) => (
              <li key={marker}>{markers[marker]}</li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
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
