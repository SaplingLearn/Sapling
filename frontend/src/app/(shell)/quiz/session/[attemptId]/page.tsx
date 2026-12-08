import { Suspense } from "react";

import { QuizSessionRoute } from "@/components/quizV2/QuizSessionRoute";

/**
 * `/quiz/session/[attemptId]` — one quiz session at its own URL (§3.6).
 *
 * The session runs in focus mode, so the shell's SideNav hides itself while
 * it is on screen (`[data-quiz-session]`, `globals.css`). The route is still
 * under `(shell)` because everything else about the layout — fonts, flags,
 * the user context — is the shell's.
 */
export default async function QuizSessionPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  return (
    <Suspense fallback={null}>
      <QuizSessionRoute attemptId={attemptId} />
    </Suspense>
  );
}
