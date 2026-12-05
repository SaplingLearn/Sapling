"use client";

/**
 * The Study hub's "Resume quiz" card (Phase 3 step 12; spec §9.6).
 *
 * A quiz left half-finished is the most valuable thing on the hub's rail:
 * the student already chose it, already waited ten seconds for it to build,
 * and already answered part of it. This is the one surface that offers it
 * back, and a session nobody is reminded of expires silently after seven
 * days.
 *
 * **It renders nothing it is not sure about.** No flag, no session, a
 * failed request, a session with no items — every one of those draws
 * nothing at all rather than an empty card or a spinner. The rail is
 * somebody else's screen, and a quiz feature that puts a broken box on the
 * Study hub has made the hub worse to fix a problem that only quiz has.
 *
 * It is deliberately self-contained: the hub passes a course id and gets a
 * node back. The alternative was threading a quiz fetch through
 * `useStudyData`, which would make the hub's data layer know about the
 * quiz's flag, its API and its session shape.
 */

import React from "react";
import { useRouter } from "next/navigation";

import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { fetchQuizV2Resume } from "@/lib/quizV2/api";
import type { QuizV2Resumable } from "@/lib/quizV2/types";

import { previewTitle } from "./QuizV2Preview";
import { QuizV2ResumeCard } from "./QuizV2States";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "Paused 2 hours ago", in the one unit that reads naturally.
 *
 * Coarse on purpose: the student is deciding whether to pick a quiz back
 * up, and "Paused 2 hours ago" answers that where "Paused 2 hours and 14
 * minutes ago" is just a longer way to say the same thing.
 */
export function pausedLabel(at: string | null | undefined, now: number): string | null {
  if (!at) return null;
  const then = Date.parse(at);
  if (Number.isNaN(then)) return null;
  const ago = now - then;
  if (ago < 0) return null;
  if (ago < HOUR) {
    const mins = Math.max(1, Math.round(ago / MINUTE));
    return `Paused ${mins} minute${mins === 1 ? "" : "s"} ago`;
  }
  if (ago < DAY) {
    const hours = Math.round(ago / HOUR);
    return `Paused ${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.round(ago / DAY);
  return `Paused ${days} day${days === 1 ? "" : "s"} ago`;
}

/** When the student actually stopped, best known. */
export function pausedAt(session: NonNullable<QuizV2Resumable["session"]>): string | null {
  return session.abandoned_at ?? session.started_at ?? session.created_at ?? null;
}

export interface QuizV2ResumeRailProps {
  courseId?: string | null;
  /** Test seam: a fixed "now". */
  now?: number;
}

export function QuizV2ResumeRail({ courseId, now }: QuizV2ResumeRailProps) {
  const router = useRouter();
  const { userId } = useUser();
  const on = useFlag("quiz_v2") === "on";
  const [found, setFound] = React.useState<QuizV2Resumable | null>(null);
  // Read once, when the answer lands, rather than on every render: a clock
  // read during render is impure, and "Paused 2 hours ago" does not need to
  // tick anyway.
  const [readAt, setReadAt] = React.useState<number | null>(null);
  const [dismissed, setDismissed] = React.useState(false);

  React.useEffect(() => {
    if (!on || !userId) return undefined;
    let live = true;
    void (async () => {
      try {
        const answer = await fetchQuizV2Resume(userId, courseId);
        if (live) {
          setFound(answer);
          setReadAt(Date.now());
        }
      } catch {
        // The hub is not ours to break. A rail with no resume card is the
        // hub as it was before this feature existed.
        if (live) setFound(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [on, userId, courseId]);

  const session = found?.session;
  const total = found?.progress?.total ?? 0;
  if (!session || dismissed || total === 0) return null;

  return (
    <QuizV2ResumeCard
      title={previewTitle(found?.concepts ?? [])}
      done={found?.progress?.answered ?? 0}
      total={total}
      pausedLabel={pausedLabel(pausedAt(session), now ?? readAt ?? 0) ?? undefined}
      onResume={() => router.push(`/quiz?session=${encodeURIComponent(session.id)}&from=hub`)}
      // Dismissed, not abandoned: the session stays resumable from history
      // and expires on its own. A student who clears the card by accident
      // has not lost the quiz behind it.
      onDiscard={() => setDismissed(true)}
    />
  );
}
