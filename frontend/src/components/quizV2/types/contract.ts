/**
 * What every question type's renderer agrees to (Phase 3 steps 5–9).
 *
 * Twenty-six types, one contract. A type is a component plus a predicate:
 * draw the question, and say whether it has been answered. Everything else —
 * the wager, hints, Check, the feedback card — belongs to the
 * session chrome and is written once.
 *
 * **The predicate is the load-bearing half.** §9.2: Check lights up "when the
 * type's answered rule holds", and that rule is per type — `sequence` is
 * answered the moment it is shown (its starting order is an answer), `fill`
 * only once every blank has something in it. Getting it wrong in either
 * direction is a real failure: too eager and a student submits a half-filled
 * answer they thought was complete, too strict and Check never lights and
 * they cannot continue at all.
 *
 * **The draft is the student's, not ours.** `null` means untouched, which is
 * how "has not answered" is told from "answered with an empty value" — a
 * student who clears a text box HAS answered, with nothing, and the two
 * cases earn different things.
 *
 * **No renderer ever sees a key.** The served payload carries no answer
 * (`ITEM_PUBLIC_COLS` omits `key_json`), so there is nothing here to hide.
 * A renderer that needed the key to draw the question would be a renderer
 * that could leak it.
 */

import type React from "react";

/** The in-progress answer. Shape is the type's own (§4). */
export type Draft = Record<string, unknown> | null;

export interface TypeProps {
  /** The served payload (§4). Never carries the key. */
  payload: Record<string, unknown>;
  draft: Draft;
  onDraft: (value: Record<string, unknown>) => void;
  /** True once the answer is submitted: the question goes read-only, and
   *  the feedback card beside it does the explaining. */
  locked?: boolean;
  /** The graded result, where a type marks up its own question (a wrong
   *  option, a missed blank). Absent until Check. */
  result?: {
    outcome: string;
    /** Per-part correctness, for the types §5 marks in parts. */
    parts?: Record<string, boolean> | null;
    key?: Record<string, unknown> | null;
  } | null;
  /**
   * `dialogue` only (§4.15): ask the classmate for a reply to what the
   * student just said. The session owns the request, as it owns every
   * other; a type only says what was said. Resolves to "" when nothing
   * came back, and may reject: either way the student's turn stands.
   */
  onAsk?: (text: string, earlier: DialogueTurn[]) => Promise<string>;
}

/** One line of a `dialogue` conversation, as the server names it. */
export interface DialogueTurn {
  speaker: "student" | "persona";
  text: string;
}

export interface QuizV2TypeRenderer {
  /** The catalog key (§4). */
  type: string;
  Component: React.ComponentType<TypeProps>;
  /**
   * §9.2: may Check light up?
   *
   * Takes the payload too, because "every blank filled" needs to know how
   * many blanks there are. Must be total: a malformed payload answers
   * `false` rather than throwing, so a bad item is a question the student
   * cannot submit rather than a screen that will not render.
   */
  answered: (draft: Draft, payload: Record<string, unknown>) => boolean;
  /**
   * True when the renderer draws `payload.stem` itself, in its own place
   * (a scenario above its box, a case above its parts). Every other type
   * leaves the stem to the question card, which draws it once between the
   * prompt and the renderer: any type's writer shape may carry a stem (the
   * overflow of an over-long prompt lands there), and one that nobody drew
   * would be half a question.
   */
  ownStem?: boolean;
}

/** A non-empty string, after trimming. The commonest answered rule. */
export function hasText(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** An index the student actually chose. `0` is a valid choice, so this
 *  cannot be a truthiness test — the bug that marks option A as unanswered. */
export function isIndex(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The letter shown beside an option. A, B, C … */
export function letterFor(index: number): string {
  return String.fromCharCode(65 + index);
}
