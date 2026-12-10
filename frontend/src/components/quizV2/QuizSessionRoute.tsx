"use client";

/**
 * `/quiz/session/[attemptId]` — one session, at its own URL (handoff §3.6).
 *
 * A session has its own address so a refresh resumes at the same question
 * and phase, and so Back can mean "leave this session" rather than "go to
 * the page before it".
 */

import React from "react";

import { QuizV2Screen } from "./QuizV2Screen";

export function QuizSessionRoute({ attemptId }: { attemptId: string }) {
  return <QuizV2Screen sessionId={attemptId} />;
}
