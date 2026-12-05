import { Suspense } from "react";

import { QuizRoute } from "@/components/quiz/QuizRoute";

/**
 * `/quiz`.
 *
 * `QuizRoute` picks the quiz v2 surface or the old screen off the `quiz_v2`
 * flag (spec §14). Both read the entry off `useSearchParams`, which App
 * Router requires to sit under a Suspense boundary.
 */
export default function QuizPage() {
  return (
    <Suspense fallback={null}>
      <QuizRoute />
    </Suspense>
  );
}
