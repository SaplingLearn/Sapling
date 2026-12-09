import { Suspense } from "react";

import { QuizSessionPageSkeleton } from "@/components/quizV2/QuizPageSkeletons";
import { QuizSessionRoute } from "@/components/quizV2/QuizSessionRoute";

/**
 * `/quiz/session/[attemptId]` — one quiz session at its own URL (§3.6).
 *
 * A session is a page of the app like any other: it renders in the shell's
 * `<main>`, under the house top bar, with the side nav beside it.
 */
export default async function QuizSessionPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  return (
    <Suspense fallback={<QuizSessionPageSkeleton />}>
      <QuizSessionRoute attemptId={attemptId} />
    </Suspense>
  );
}
