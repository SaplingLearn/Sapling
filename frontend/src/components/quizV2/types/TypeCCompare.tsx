"use client";

/**
 * `compare` (§4.13), drawn as the simulation draws it (`Quiz Simulation.dc.html`
 * :467): one rounded card, a tinted header row, and a labelled row per feature
 * with a choice in each column.
 *
 * It stays a real table whose cells are labelled by row and column. A chosen
 * cell takes the selected look the option rows have; on the final Check each
 * cell turns green with a check or coral with a cross, by the grader's mark for
 * that cell. A retryable miss hands down no marks, so the table shows the
 * student's own choices and nothing else.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { VerdictBadge } from "../kit";
import type { Draft, TypeProps } from "./contract";
import { asArray, hasText, isIndex } from "./contract";

const CELL_LOOK = {
  right: "border-positive bg-quiz-right",
  wrong: "border-state-struggle bg-quiz-wrong",
  chosen: "border-brand-forest-bright bg-accent-soft",
  open: "border-border bg-bg-panel",
} as const;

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
    <div
      className="overflow-hidden rounded-xl border border-border bg-bg-panel"
      data-testid="quiz-v2-compare-card"
    >
      <table className="w-full border-collapse text-md" data-testid="quiz-v2-compare">
        <thead>
          <tr className="bg-bg-subtle">
            <th scope="col" className="w-[28%] p-3 text-left text-text-muted">
              {/* The row label column has no heading of its own; naming it
                  "Feature" would claim something about the rows we do not
                  know. */}
            </th>
            {columns.map((column, i) => (
              <th key={i} scope="col" className="p-3 text-left text-base font-semibold text-text">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-t border-border">
              <th scope="row" className="p-3 text-left text-base font-semibold text-text">
                {row}
              </th>
              {columns.map((_column, c) => {
                const value = cells[r]?.[c] ?? null;
                const marked = parts?.[`${r}.${c}`];
                const filled = isIndex(value) || hasText(value);
                const look =
                  marked === true
                    ? "right"
                    : marked === false
                      ? "wrong"
                      : filled
                        ? "chosen"
                        : "open";
                const label = `${row}, ${columns[c]}`;
                const field = cn(
                  "h-11 min-w-0 flex-1 rounded-lg border px-3 text-base text-text outline-none focus-visible:border-accent disabled:opacity-100",
                  CELL_LOOK[look],
                );
                return (
                  <td key={c} className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      {cellOptions.length > 0 ? (
                        <select
                          value={isIndex(value) ? String(value) : ""}
                          onChange={(e) => !locked && set(r, c, Number(e.target.value))}
                          disabled={locked}
                          aria-label={label}
                          data-mark={marked === undefined ? "none" : marked ? "right" : "wrong"}
                          className={field}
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
                          data-mark={marked === undefined ? "none" : marked ? "right" : "wrong"}
                          className={field}
                          data-testid={`quiz-v2-cell-${r}-${c}`}
                        />
                      )}
                      {/* The mark's slot is held whether or not there is a
                          mark in it, so the final Check does not move the
                          column under the student's eye. */}
                      <span className="grid size-[22px] shrink-0 place-items-center">
                        {marked !== undefined && (
                          <VerdictBadge verdict={marked ? "correct" : "wrong"} size={22} />
                        )}
                      </span>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
