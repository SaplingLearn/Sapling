"use client";

import { AIDisclaimerChip } from "@/components/chat/AIDisclaimerChip";
import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { TopBar } from "@/components/TopBar";

import { skeletonColumns } from "./HomeStates";
import "../quiz.css";
import "./home.css";

/**
 * Quiz home's frame with the loading columns in it: `QuizHome`'s own wrappers
 * (`.quiz-home > .quiz-inset--home > .quiz-col--home`), so the columns sit on
 * the page's edges. QuizScreen shows it until the user is known.
 */
export function QuizHomeBodySkeleton() {
  return (
    <div className="quiz-home" role="status" aria-busy="true" aria-label="Loading your quiz" data-testid="quiz-home-skeleton">
      <div className="quiz-inset--home">
        <div className="quiz-col quiz-col--home">{skeletonColumns()}</div>
      </div>
    </div>
  );
}

/**
 * The whole quiz page before its screen has loaded (the route's loading.tsx
 * and Suspense fallback): QuizScreen's chrome (its TopBar, the back link in
 * outline since it depends on where the student came from) over the home's
 * loading columns.
 */
export function QuizPageSkeleton() {
  return (
    <FullHeightScreen className="quiz-root">
      <TopBar
        title="Quiz"
        subtitle="Test what you know."
        actions={<><AIDisclaimerChip /><B className="quiz-sk-back" /></>}
      />
      <div className="quiz-body quiz-body--home">
        <QuizHomeBodySkeleton />
      </div>
    </FullHeightScreen>
  );
}
