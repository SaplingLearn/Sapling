import { Suspense } from "react";

import { QuizRoute } from "@/components/quizV2/QuizRoute";

/**
 * `/quiz`.
 *
 * The quiz reads its entry off `useSearchParams`, which App Router requires
 * to sit under a Suspense boundary.
 */
export default function QuizPage() {
  return (
    <Suspense fallback={null}>
      <QuizRoute />
    </Suspense>
  );
}
