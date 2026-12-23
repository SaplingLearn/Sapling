"use client";

/**
 * The quiz setup as a modal over another page: the Study page's Quiz box
 * "Adjust". It is the Quizzes page's own setup (./QuizSetupFlow.tsx), its
 * Start card alone (owner, 2026-12-10: no "Start a quiz" title over it and no
 * Due for review under it): what the quiz is for, its length and style, Pick
 * concepts and Copy an exam, and a start goes to the session as a start on
 * `/quiz` does.
 *
 * What it needs is read by it, not by the page under it: the quiz config and
 * the course's concepts are read when it is first mounted (the page mounts it
 * as the pointer or focus reaches Adjust, so it is usually ready by the
 * press), Library only once the Advanced panel opens. A dialog stands in while
 * they are read or after a read or a start fails, under the setup's title and
 * width, so the dialog keeps its place; the setup then takes its place without
 * animating in a second time.
 *
 * Each open starts a fresh plan on the exam the page has selected, when the
 * course's concepts name it; otherwise on the setup's default.
 */

import React from "react";

import Dialog from "@/components/Dialog";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { readEntry, type QuizV2Entry } from "@/lib/quizV2/entry";
import type { QuizV2ConceptTile, QuizV2Config, QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { QuizV2Error } from "../QuizV2States";
import { useDueReviews, useLauncherSetup, type Loaded } from "../launcher/useLauncherData";
import { examSubjectKey } from "./quizListModel";
import { QuizSetupFlow } from "./QuizSetupFlow";
import { SETUP_TITLE, SETUP_WIDTH } from "./SetupDialog";
import { useQuizSetupFlow } from "./useQuizSetupFlow";
import { useQuizStart, type QuizStart } from "./useQuizStart";

export interface QuizSetupModalProps {
  userId: string;
  courseId: string;
  /** The exam the page has selected, by title; null: none. */
  examTitle: string | null;
  open: boolean;
  /** The page the session's Back and Leave return to. */
  returnTo: string;
  /** How the page leaves for the session (the Study page's fade). */
  onNavigate: (href: string) => void;
  onClose: () => void;
}

export function QuizSetupModal(props: QuizSetupModalProps) {
  const { userId, courseId, returnTo, open, onClose } = props;
  // The session's way back, as a link from the page would carry it.
  const back = React.useMemo(() => new URLSearchParams({ from: "link", return: returnTo }), [returnTo]);
  const entry = React.useMemo(
    () => readEntry(new URLSearchParams({ course: courseId, from: "link", return: returnTo })),
    [courseId, returnTo],
  );
  const setup = useLauncherSetup(userId, courseId, true);
  // Never read: the Adjust dialog has no Due for review.
  const reviews = useDueReviews(userId, courseId, false);
  const start = useQuizStart({ userId, courseId, entry, setup, back, navigate: props.onNavigate });
  const ready = setup.status === "ready" && setup.config !== null;
  // Whether a stand-in was on screen in this open: the setup that follows it
  // opens in its place rather than fading in again.
  const [framed, setFramed] = React.useState(false);
  const standIn = open && (Boolean(start.failure) || !ready);
  if (standIn && !framed) setFramed(true);
  if (!open && framed) setFramed(false);
  if (!open) return null;

  return (
    <>
      {start.failure ? (
        <Frame onClose={() => { start.dismiss(); onClose(); }}>
          <QuizV2Error code={start.failure.code} retryable={start.failure.retryable} onRetry={start.retry} onSetup={start.dismiss} />
        </Frame>
      ) : (
        !ready && (
          <Frame onClose={onClose}>
            {setup.status === "failed" ? <QuizV2Error code="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={setup.reload} /> : <SetupLoading />}
          </Frame>
        )
      )}
      {ready && (
        // Kept mounted under a failure, so "Change the mix" comes back to the
        // dialog and the choices the student had made.
        <SetupBody
          userId={userId}
          courseId={courseId}
          entry={entry}
          config={setup.config!}
          tiles={setup.tiles}
          reviews={reviews}
          start={start}
          examTitle={props.examTitle}
          appear={!framed}
          onClose={onClose}
        />
      )}
    </>
  );
}

/** The plan and its dialogs, for one open. */
function SetupBody(props: {
  userId: string;
  courseId: string;
  entry: QuizV2Entry;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  reviews: Loaded<QuizV2ReviewPlan | null>;
  start: QuizStart;
  examTitle: string | null;
  appear: boolean;
  onClose: () => void;
}) {
  const { config, tiles, start } = props;
  const flow = useQuizSetupFlow({
    userId: props.userId,
    courseId: props.courseId,
    entry: props.entry,
    config,
    tiles,
    start,
    initial: "setup",
    subject: examSubjectKey(tiles, props.examTitle),
    onClosed: props.onClose,
  });
  return (
    <QuizSetupFlow flow={flow} config={config} tiles={tiles} courseId={props.courseId} reviews={props.reviews} start={start}
      startOnly appear={props.appear} />
  );
}

/** The setup's dialog, around what stands in for it. */
function Frame({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <Dialog open onClose={onClose} title={SETUP_TITLE} width={SETUP_WIDTH}>
      {children}
    </Dialog>
  );
}

/** The Start card in outline while the course's concepts are read. */
function SetupLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Getting your quiz options" className="flex flex-col gap-4" data-testid="quiz-v2-setup-loading">
      <B className="h-11 w-full rounded-md" />
      <B className="h-3.5 w-24 rounded-xs" />
      <div className="grid grid-cols-3 gap-2">
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
      </div>
      <B className="h-9 w-28 self-end rounded-md" />
    </div>
  );
}
