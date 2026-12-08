"use client";
/** A quiz call that failed: what happened, Try again where it can be retried,
 *  and Back. The quiz route's error screen, and the embedded practice run's. */
import React from "react";
import type { QuizError } from "@/lib/quiz/errors";
import type { QuizActions } from "@/lib/quiz/useQuizSession";

export function QuizErrorPanel({ error, actions }: { error: QuizError; actions: Pick<QuizActions, "retry" | "dismissError"> }) {
  return (
    <div className="quiz-error" role="alert" data-testid="quiz-error">
      <h2 className="h-serif quiz-error__title">That didn&apos;t work</h2>
      <p className="quiz-error__body">{error.message}</p>
      <div className="quiz-error__actions">
        {error.retryable && (
          <button
            type="button"
            className="btn btn--primary"
            data-testid="quiz-error-retry"
            onClick={() => actions.retry()}
          >
            Try again
          </button>
        )}
        <button
          type="button"
          className="btn"
          data-testid="quiz-error-back"
          onClick={() => actions.dismissError()}
        >
          Back
        </button>
      </div>
      {error.requestId && (
        <span className="quiz-error__request-id">
          Reference {error.requestId}
        </span>
      )}
    </div>
  );
}
