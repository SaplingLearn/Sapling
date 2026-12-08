"use client";

/**
 * `/quiz/session/[attemptId]` — one session, at its own URL (handoff §3.6).
 *
 * A session has its own address so a refresh resumes at the same question
 * and phase, and so Back can mean "leave this session" rather than "go to
 * the page before it".
 *
 * **Flag off, this route does not exist for the student.** Quiz v2 is the
 * only thing that has sessions at a URL; with the flag off there is nothing
 * here to show, so it sends them to `/quiz` and the old quiz answers. Not a
 * 404: a student who followed a link they were given should land somewhere
 * that works. This sits beside `QuizRoute` and keeps its rule — the v2 tree
 * never enters the React tree for a student who is not on it, which is why
 * the import is lazy.
 */

import React from "react";
import { useRouter } from "next/navigation";

import { useFlagMap } from "@/context/FlagsContext";

const QuizV2Screen = React.lazy(() =>
  import("@/components/quizV2/QuizV2Screen").then((m) => ({ default: m.QuizV2Screen })),
);

export function QuizSessionRoute({ attemptId }: { attemptId: string }) {
  // `ready`, not just the value. Before the flag map arrives every flag reads
  // as off, and redirecting on that sends a student with quiz v2 ON back to
  // `/quiz` the instant they open a session link — the link works, the answer
  // just had not arrived yet.
  const { flags, ready } = useFlagMap();
  const quizV2 = flags.quiz_v2 === "on";
  const router = useRouter();

  React.useEffect(() => {
    if (ready && !quizV2) router.replace("/quiz");
  }, [ready, quizV2, router]);

  if (!ready || !quizV2) return null;
  return (
    <React.Suspense fallback={null}>
      <QuizV2Screen sessionId={attemptId} />
    </React.Suspense>
  );
}
