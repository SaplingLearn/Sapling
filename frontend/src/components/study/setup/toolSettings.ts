/**
 * The settings each Study tool was last set to, per student, course and tool.
 * A light per-viewer convenience (browser storage, never shared, never read by
 * the server): a missing, unreadable or stale entry falls back to the tool's
 * defaults, so losing it costs only the student's last choice.
 */
import React from "react";
import type { StudyToolSetup, ToolContext } from "./types";

const PREFIX = "sapling.study.tool.v1";

function storageKey(ctx: Pick<ToolContext, "userId" | "courseId">, tool: string): string {
  return `${PREFIX}:${ctx.userId}:${ctx.courseId}:${tool}`;
}

export function readSaved(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeSaved(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the choice lasts this visit only
  }
}

/** The tool's settings for this course, and a setter that also stores them. */
export function useToolSettings<S>(setup: StudyToolSetup<S>, ctx: ToolContext): [S, (next: S) => void] {
  const key = storageKey(ctx, setup.id);
  const [state, setState] = React.useState<{ key: string; value: S } | null>(null);
  const value = state && state.key === key ? state.value : setup.normalize(readSaved(key), ctx) ?? setup.defaults(ctx);
  const set = React.useCallback(
    (next: S) => {
      writeSaved(key, next);
      setState({ key, value: next });
    },
    [key],
  );
  return [value, set];
}
