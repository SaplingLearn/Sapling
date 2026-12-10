"use client";

/**
 * `compare` (§4.13): a labelled row per feature with a choice in each
 * column.
 *
 * It is a real table whose cells are labelled by row and column. Where the
 * card is wide enough it reads as one: the column names once, in the head.
 * On a phone the rows stack, and each cell carries its column's name beside
 * it instead, so nothing has to scroll sideways.
 *
 * A cell is the house select (or the app's text field, where the item gives
 * no options). On the final Check each cell takes the grader's mark for
 * that cell, and the cells that were not right are listed with what they
 * should have been. A retryable miss hands down no marks, so the table
 * shows the student's own choices and nothing else.
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, hasText, isIndex } from "./contract";
import { AnswerSelect, Reveal, RevealList, TypeRoot } from "./shared";
import { INLINE_FIELD } from "./TypeAText";
import { FIELD_TONE, MarkSlot, partMark, verdictOfMark, type Tone, type Verdict } from "./tone";

type Cell = string | number | null;

/** A cell's verdict: the grader's own mark for it (named "Row / Column", or
 *  by position), else the key where the cell is a choice. */
function cellVerdict(
  result: TypeProps["result"],
  labels: string[],
  value: Cell,
  expected: unknown,
): Verdict | null {
  if (!result) return null;
  const marked = verdictOfMark(partMark(result.parts, ...labels));
  if (marked) return marked;
  if (result.outcome === "correct") return "right";
  return isIndex(expected) && isIndex(value) ? (value === expected ? "right" : "wrong") : null;
}

function CellControl({
  value,
  options,
  onChange,
  locked,
  tone,
  label,
  testid,
}: {
  value: Cell;
  options: string[];
  onChange: (value: string | number) => void;
  locked: boolean;
  tone: Tone;
  label: string;
  testid: string;
}) {
  if (options.length > 0) {
    return (
      <AnswerSelect
        value={isIndex(value) ? String(value) : ""}
        options={options.map((option, i) => ({ value: String(i), label: option }))}
        onChange={(next) => onChange(Number(next))}
        label={label}
        placeholder="Choose…"
        locked={locked}
        tone={tone}
        className="min-w-0 flex-1"
        testid={testid}
      />
    );
  }
  return (
    <input
      type="text"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => !locked && onChange(e.target.value)}
      readOnly={locked}
      aria-label={label}
      className={cn(INLINE_FIELD, "min-w-0 flex-1", FIELD_TONE[tone])}
      data-testid={testid}
    />
  );
}

export function CompareQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const columns = asArray(payload.columns).map((c) => String(c ?? ""));
  const rows = asArray(payload.rows).map((r) => String(r ?? ""));
  const cellOptions = asArray(payload.cell_options).map((o) => String(o ?? ""));
  // The server's shape, not a flat "r.c" record: `compare`'s answer is
  // `cells: list[list[int | str | None]]`, the same grid as the key, and a
  // record keyed "0.0" failed to parse on every Check — the type could not
  // be answered at all.
  const cells = asGrid(draft?.cells, rows.length, columns.length);
  const keyCells = asArray(result?.key?.cells).map(asArray);

  const set = (row: number, col: number, value: string | number) => {
    const next = cells.map((line) => [...line]);
    next[row][col] = value;
    onDraft({ cells: next });
  };

  const verdictAt = (r: number, c: number) =>
    cellVerdict(result, [`${rows[r]} / ${columns[c]}`, `${r}.${c}`], cells[r]?.[c] ?? null, keyCells[r]?.[c]);

  /** What a cell should have held, in words. */
  const expectedAt = (r: number, c: number): string | null => {
    const expected = keyCells[r]?.[c];
    if (isIndex(expected)) return cellOptions[expected as number] ?? null;
    return typeof expected === "string" && expected ? expected : null;
  };

  const missed = rows.flatMap((row, r) =>
    columns.flatMap((column, c) => {
      const answer = verdictAt(r, c) === "wrong" ? expectedAt(r, c) : null;
      return answer ? [{ id: `${r}-${c}`, label: `${row}, ${column}`, answer }] : [];
    }),
  );

  return (
    <TypeRoot>
      <div className="@container w-full" data-testid="quiz-v2-compare-card">
        <table className="w-full border-collapse @max-lg:block" data-testid="quiz-v2-compare">
          <thead className="@max-lg:sr-only">
            <tr>
              {/* The row label column has no heading of its own; naming it
                  "Feature" would claim something about the rows we do not
                  know. */}
              <td className="w-1/4 p-0" />
              {columns.map((column, i) => (
                <th key={i} scope="col" className="label-micro px-2 pb-2 text-left">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="@max-lg:flex @max-lg:flex-col @max-lg:gap-4">
            {rows.map((row, r) => (
              <tr
                key={r}
                className="border-t border-border @max-lg:flex @max-lg:flex-col @max-lg:gap-2 @max-lg:border-0"
              >
                <th
                  scope="row"
                  className="py-2 pr-2 text-left text-base font-medium text-text @max-lg:p-0"
                >
                  {row}
                </th>
                {columns.map((column, c) => {
                  const value = cells[r]?.[c] ?? null;
                  const verdict = verdictAt(r, c);
                  const filled = isIndex(value) || hasText(value);
                  return (
                    <td
                      key={c}
                      className="p-2 align-middle @max-lg:p-0"
                      data-mark={verdict ?? "none"}
                      data-testid={`quiz-v2-cell-${r}-${c}-box`}
                    >
                      <div className="flex items-center gap-2">
                        {/* Stacked, the head row is gone, so each cell says
                            which column it is. */}
                        <span className="label-micro w-24 shrink-0 @lg:hidden" aria-hidden="true">
                          {column}
                        </span>
                        <CellControl
                          value={value}
                          options={cellOptions}
                          onChange={(next) => set(r, c, next)}
                          locked={Boolean(locked)}
                          tone={verdict ?? (filled ? "sel" : "plain")}
                          label={`${row}, ${column}`}
                          testid={`quiz-v2-cell-${r}-${c}`}
                        />
                        {/* The mark's slot is held whether or not there is a
                            mark in it, so the final Check does not move the
                            column under the student's eye. */}
                        <MarkSlot verdict={verdict} />
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {missed.length > 0 && (
        <Reveal testid="quiz-v2-compare-answer">
          <RevealList>
            {missed.map((cell) => (
              <li key={cell.id}>
                {cell.label}: {cell.answer}
              </li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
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
function asGrid(value: unknown, rows: number, columns: number): Cell[][] {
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
