"use client";

/**
 * The XP/streak line on the results screen (R-9).
 *
 * `POST /api/quiz/submit` pays XP through `award_xp_safe` and bumps the streak
 * inside `apply_graph_update`. The line is the student's whole XP change over
 * the quiz, a badge's own XP included, so it is a subtraction of two totals:
 *
 *  - before: `GET /api/gamification/me`, read at session start;
 *  - after: the same `/me` snapshot the submit reply already carries in its
 *    `gamification` block (G8, `SubmitGamification` in `./types`). `/me` is
 *    read again only when the reply has no snapshot (its read failed, or the
 *    backend predates the block).
 *
 * Not `xp_awarded`: that is the quiz's own award and leaves a badge's XP out
 * (R-9a).
 *
 * Both halves are best-effort. If either is missing the whole line is omitted
 * rather than showing a delta we'd have had to invent.
 */

import { useCallback, useRef, useState } from "react";
import { fetchGamificationMe } from "@/lib/api";
import type { GamificationMe } from "@/lib/types";
import type { QuizSession, SubmitGamification } from "./types";

export interface GamificationDelta {
  /** The pre-quiz snapshot, for anything that wants to render it live. */
  before: GamificationMe | null;
  /** Take the "before" reading. Call at session start; never throws. */
  snapshotBefore(): Promise<void>;
  /** Take the "after" reading. Call once the submit has landed; never throws. */
  readAfter(): Promise<{ xp: number; streak: number } | null>;
  /** The two composed into the session's `xp` field: `null` if either half is
   *  missing. `card` is the submit reply's `gamification` block; with a
   *  snapshot in it, nothing is read. */
  deltaAfterSubmit(card?: SubmitGamification): Promise<QuizSession["xp"]>;
}

export function useGamificationDelta(userId: string): GamificationDelta {
  const [before, setBefore] = useState<GamificationMe | null>(null);
  // The ref is what the async submit chain reads: a closure captured at render
  // time would still be holding the pre-snapshot `null`.
  const beforeRef = useRef<GamificationMe | null>(null);

  const snapshotBefore = useCallback(async () => {
    if (!userId) return;
    try {
      const me = await fetchGamificationMe(userId);
      beforeRef.current = me;
      setBefore(me);
    } catch {
      beforeRef.current = null;
      setBefore(null);
    }
  }, [userId]);

  const readAfter = useCallback(async () => {
    if (!userId) return null;
    try {
      const me = await fetchGamificationMe(userId);
      return { xp: me.total_xp, streak: me.streak };
    } catch {
      return null;
    }
  }, [userId]);

  const deltaAfterSubmit = useCallback(async (card?: SubmitGamification) => {
    const start = beforeRef.current;
    const end = card?.total_xp !== undefined
      ? { xp: card.total_xp, streak: card.streak }
      : await readAfter();
    if (!start || !end) return null;
    return { before: start.total_xp, after: end.xp, streak: end.streak };
  }, [readAfter]);

  return { before, snapshotBefore, readAfter, deltaAfterSubmit };
}
