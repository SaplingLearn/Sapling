"use client";

/**
 * Concept types (Phase 3 step 7; spec §4.11–§4.15):
 * explain, connect, compare, flaw, dialogue.
 *
 * These ask a student to say what they understand rather than to recognise
 * it, which is why most of them are graded by a model (§5.3) — and why the
 * interaction has to be unambiguous. A student who is unsure what the widget
 * wants will write less, and less writing is less evidence.
 *
 * `connect` pairs by clicking an item then its match, which is the
 * handoff's own interaction and needs no parallel keyboard path — every
 * item is already a button. Dragging works too. `compare` is a real table
 * whose cells are labelled by row and column, so a screen reader user
 * knows where they are.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { ChoiceGroup, Stem, TextAnswer, wordCount } from "./shared";
import { useDragDrop } from "./useDragDrop";

/** Spec §4.11: an explanation needs three words before Check lights up. */
export const EXPLAIN_MIN_WORDS = 3;

/** Spec §4.15: at most six student turns, and Finish after the first. */
export const DIALOGUE_MAX_TURNS = 6;

// ── explain (§4.11) ────────────────────────────────────────────────────────

export function ExplainQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-explain">
      {payload.prompt ? <p className="text-base text-text">{String(payload.prompt)}</p> : null}
      <TextAnswer
        value={typeof draft?.text === "string" ? draft.text : ""}
        onChange={(text) => onDraft({ ...asRecord(draft), text })}
        locked={locked}
        label="Your explanation"
        testid="quiz-v2-explain"
        rows={5}
        minWords={EXPLAIN_MIN_WORDS}
        placeholder="In your own words…"
      />
    </div>
  );
}

export function explainAnswered(draft: Draft): boolean {
  const text = typeof draft?.text === "string" ? draft.text : "";
  return wordCount(text) >= EXPLAIN_MIN_WORDS;
}

// ── connect (§4.12) ────────────────────────────────────────────────────────

/**
 * Click an item, then its match — the handoff's own interaction ("Click an
 * item, then its match."), with dragging on top.
 *
 * Both paths call the same `pair`, so they cannot drift. Clicking is what
 * makes this reachable without a pointer (A135): every item is a button, so
 * Tab reaches it and Enter picks it, and nothing here needs a parallel
 * keyboard implementation of a drag.
 */
export function ConnectQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const left = asArray(payload.left).map((s) => String(s ?? ""));
  const right = asArray(payload.right).map((s) => String(s ?? ""));
  const pairs = asRecord(draft?.pairs);
  const parts = result?.parts ?? null;
  const [held, setHeld] = React.useState<number | null>(null);

  const pair = (leftIndex: number, rightIndex: number) => {
    if (locked) return;
    onDraft({ pairs: { ...pairs, [String(leftIndex)]: rightIndex } });
    setHeld(null);
  };
  const drag = useDragDrop((source, target) => pair(source, Number(target)), !locked);

  const matchedBy = (rightIndex: number) =>
    left.findIndex((_item, i) => pairs[String(i)] === rightIndex);

  return (
    <div className="grid grid-cols-2 gap-3" data-testid="quiz-v2-connect">
      <div className="flex flex-col gap-1.5" role="group" aria-label="Items">
        {left.map((item, index) => {
          const marked = parts?.[String(index)];
          const done = isIndex(pairs[String(index)]);
          return (
            <button
              key={index}
              type="button"
              {...drag.source(index)}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked}
              aria-pressed={held === index}
              aria-label={
                done
                  ? `${item}, paired with ${right[pairs[String(index)] as number]}`
                  : `${item}, not paired`
              }
              className={cn(
                // Raised like any other option (§4.3): border-[1.5px] + the
                // shared raise classes, not a hand-rolled shadow.
                "rounded-quiz border-[1.5px] px-2 py-1.5 text-left text-md",
                q.raisedSm,
                held === index
                  ? cn("border-accent bg-accent/15 text-text [--raise:var(--sap-300)]", q.lifted)
                  : marked === true
                    ? "border-accent text-text [--raise:var(--raise-ok)]"
                    : marked === false
                      ? "border-err text-text [--raise:var(--raise-err)]"
                      : done
                        ? "border-border bg-bg-subtle text-text [--raise:var(--raise-neutral)]"
                        : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
              )}
              data-testid={`quiz-v2-connect-left-${index}`}
            >
              {item}
              {done && (
                <span className="ml-1 text-xs text-text-muted">
                  → {right[pairs[String(index)] as number]}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-1.5" role="group" aria-label="Matches">
        {right.map((option, index) => (
          <button
            key={index}
            type="button"
            {...drag.target(index)}
            onClick={() => held !== null && pair(held, index)}
            disabled={locked || held === null}
            aria-label={`Match with ${option}`}
            className={cn(
              "rounded-quiz border-[1.5px] px-2 py-1.5 text-left text-md",
              q.raisedSm,
              matchedBy(index) >= 0
                ? "border-border bg-bg-subtle text-text [--raise:var(--raise-neutral)]"
                : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
              drag.over === index &&
                cn("border-accent bg-accent/10 [--raise:var(--sap-300)]", q.lifted),
              held === null && !locked && "opacity-70",
            )}
            data-testid={`quiz-v2-connect-right-${index}`}
          >
            {option}
          </button>
        ))}
      </div>
      <p className="col-span-2 text-xs text-text-muted" data-testid="quiz-v2-connect-how">
        {held === null ? "Click an item, then its match." : `Matching “${left[held]}”.`}
      </p>
    </div>
  );
}

export function connectAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const left = asArray(payload.left);
  if (left.length === 0) return false;
  const pairs = asRecord(draft?.pairs);
  // Every row: §4.12 scores right/len, so a blank row is a lost mark and
  // Check staying dark is the prompt to finish.
  return left.every((_item, index) => isIndex(pairs[String(index)]));
}

// ── compare (§4.13) ────────────────────────────────────────────────────────

export function CompareQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const columns = asArray(payload.columns).map((c) => String(c ?? ""));
  const rows = asArray(payload.rows).map((r) => String(r ?? ""));
  const cellOptions = asArray(payload.cell_options).map((o) => String(o ?? ""));
  // The server's shape, not a flat "r.c" record: `compare`'s answer is
  // `cells: list[list[int | str | None]]`, the same grid as the key, and a
  // record keyed "0.0" failed to parse on every Check — the type could not
  // be answered at all.
  const cells = asGrid(draft?.cells, rows.length, columns.length);
  const parts = result?.parts ?? null;

  const set = (row: number, col: number, value: string | number) => {
    const next = cells.map((line) => [...line]);
    next[row][col] = value;
    onDraft({ cells: next });
  };

  return (
    <table className="w-full border-collapse text-md" data-testid="quiz-v2-compare">
      <thead>
        <tr>
          <th scope="col" className="border-b border-border p-2 text-left text-text-muted">
            {/* The row label column has no heading of its own; naming it
                "Feature" would claim something about the rows we do not
                know. */}
          </th>
          {columns.map((column, i) => (
            <th key={i} scope="col" className="border-b border-border p-2 text-left text-text">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            <th scope="row" className="border-b border-border p-2 text-left font-normal text-text">
              {row}
            </th>
            {columns.map((_column, c) => {
              const value = cells[r]?.[c] ?? null;
              const marked = parts?.[`${r}.${c}`];
              const label = `${row}, ${columns[c]}`;
              return (
                <td key={c} className="border-b border-border p-2">
                  {cellOptions.length > 0 ? (
                    <select
                      value={isIndex(value) ? String(value) : ""}
                      onChange={(e) => !locked && set(r, c, Number(e.target.value))}
                      disabled={locked}
                      aria-label={label}
                      className={cn(
                        "w-full rounded-md border bg-bg-panel p-1 text-md text-text outline-none focus-visible:border-accent",
                        marked === true
                          ? "border-accent"
                          : marked === false
                            ? "border-err"
                            : "border-border",
                      )}
                      data-testid={`quiz-v2-cell-${r}-${c}`}
                    >
                      <option value="">Choose…</option>
                      {cellOptions.map((option, i) => (
                        <option key={i} value={i}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={typeof value === "string" ? value : ""}
                      onChange={(e) => !locked && set(r, c, e.target.value)}
                      disabled={locked}
                      aria-label={label}
                      className={cn(
                        "w-full rounded-md border bg-bg-panel p-1 text-md text-text outline-none focus-visible:border-accent",
                        marked === true
                          ? "border-accent"
                          : marked === false
                            ? "border-err"
                            : "border-border",
                      )}
                      data-testid={`quiz-v2-cell-${r}-${c}`}
                    />
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A draft's `cells` as the grid the server expects, padded to the payload's
 * size.
 *
 * `compare` answers travel as `cells: list[list[int | str | None]]` — the
 * same shape as the key. The draft used to be a flat record keyed "0.0",
 * which parsed as nothing at all, so every Check on a `compare` item was
 * refused and the type could not be answered.
 */
function asGrid(value: unknown, rows: number, columns: number): (string | number | null)[][] {
  const grid = asArray(value);
  return Array.from({ length: rows }, (_row, r) => {
    const line = asArray(grid[r]);
    return Array.from({ length: columns }, (_col, c) => {
      const cell = line[c];
      return typeof cell === "number" || typeof cell === "string" ? cell : null;
    });
  });
}

export function compareAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const columns = asArray(payload.columns).length;
  const rows = asArray(payload.rows).length;
  if (columns === 0 || rows === 0) return false;
  const cells = asGrid(draft?.cells, rows, columns);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      const value = cells[r]?.[c] ?? null;
      if (!isIndex(value) && !hasText(value)) return false;
    }
  }
  return true;
}

// ── flaw (§4.14) ───────────────────────────────────────────────────────────

export function FlawQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const lines = asArray(payload.lines).map((l) => String(l ?? ""));
  const picked = draft?.line;
  const keyLine = result?.key?.wrong_line;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-flaw">
      <ChoiceGroup
        options={lines}
        picked={isIndex(picked) ? [picked as number] : []}
        onPick={(index) => onDraft({ ...asRecord(draft), line: index })}
        locked={locked}
        answerKey={isIndex(keyLine) ? [keyLine as number] : null}
        label="Which line is wrong?"
        testid="quiz-v2-flaw-lines"
      />
      {/* The fix is asked for ONLY after a line is picked. §4.14 scores a
          wrong line at 0 whatever the fix says, so asking for the fix first
          invites a student to write a paragraph that cannot earn anything. */}
      {isIndex(picked) && (
        <div className="flex flex-col gap-1.5">
          <p className="text-md text-text">How would you fix it?</p>
          <TextAnswer
            value={typeof draft?.fix === "string" ? draft.fix : ""}
            onChange={(fix) => onDraft({ ...asRecord(draft), fix })}
            locked={locked}
            label="Your fix"
            testid="quiz-v2-flaw-fix"
            rows={3}
          />
        </div>
      )}
    </div>
  );
}

export function flawAnswered(draft: Draft): boolean {
  // Both halves. §4.14 gives half marks for the right line with a rejected
  // fix, so there is always something to gain by writing one — but a line
  // with no fix at all cannot earn the other half.
  return isIndex(draft?.line) && hasText(draft?.fix);
}

// ── dialogue (§4.15) ───────────────────────────────────────────────────────

export interface Turn {
  /** `speaker` on the wire — the server's field name (§4.15). */
  role: "student" | "persona";
  text: string;
}

export function turnsOf(draft: Draft): Turn[] {
  return asArray(draft?.transcript)
    .map((t) => {
      const row = asRecord(t);
      return {
        // `speaker` is the server's field name; `role` was this
        // component's own and matched nothing, so a posted transcript was
        // refused and no turn ever counted as the student's.
        role: row.speaker === "student" ? ("student" as const) : ("persona" as const),
        text: String(row.text ?? ""),
      };
    })
    .filter((t) => t.text);
}

export function studentTurns(draft: Draft): number {
  return turnsOf(draft).filter((t) => t.role === "student").length;
}

export function DialogueQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const persona = String(payload.persona ?? "A classmate");
  const opening = String(payload.opening ?? "");
  const turns = turnsOf(draft);
  const used = studentTurns(draft);
  const spent = used >= DIALOGUE_MAX_TURNS;
  const [reply, setReply] = React.useState("");

  const send = () => {
    if (locked || spent || !reply.trim()) return;
    onDraft({
      ...asRecord(draft),
      transcript: [
        ...turns.map((t) => ({ speaker: t.role, text: t.text })),
        { speaker: "student", text: reply.trim() },
      ],
      pending: true,
    });
    setReply("");
  };

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-dialogue">
      <Stem text={opening} testid="quiz-v2-dialogue-opening" />
      <div className="flex flex-col gap-2" role="log" aria-label={`Conversation with ${persona}`}>
        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn(
              "max-w-[85%] rounded-md p-2 text-md",
              turn.role === "student"
                ? "self-end bg-accent/10 text-text"
                : "self-start bg-bg-subtle text-text",
            )}
            data-testid={`quiz-v2-turn-${i}`}
          >
            <span className="sr-only">{turn.role === "student" ? "You: " : `${persona}: `}</span>
            {turn.text}
          </div>
        ))}
      </div>
      {!locked && (
        <div className="flex flex-col gap-1.5">
          <TextAnswer
            value={reply}
            onChange={setReply}
            locked={spent}
            label={`Reply to ${persona}`}
            testid="quiz-v2-dialogue-reply"
            rows={2}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-text-muted" data-testid="quiz-v2-dialogue-turns">
              {spent
                ? "That is all six turns — finish when you are ready."
                : `Turn ${used + 1} of ${DIALOGUE_MAX_TURNS}`}
            </span>
            <button
              type="button"
              onClick={send}
              disabled={spent || !reply.trim()}
              className={cn(
                "h-11 rounded-quiz border-[1.5px] border-border bg-bg-panel px-5 text-base font-semibold text-text",
                "[--raise:var(--raise-neutral)] disabled:opacity-50",
                q.raised,
              )}
              data-testid="quiz-v2-dialogue-send"
            >
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function dialogueAnswered(draft: Draft): boolean {
  // §4.15: Finish enables after ONE student turn. A conversation that
  // corrected the misunderstanding in a sentence is a complete answer, and
  // demanding more would reward padding.
  return studentTurns(draft) >= 1;
}
