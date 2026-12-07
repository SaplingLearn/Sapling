"use client";
// What only the Tutor's embedded quiz run (PracticeRun) draws, as the Tutor's
// design gave it: its status strip, Hint (a client scaffold, W7.5) with its
// ladder panel, the Study guide drawer and Skip, and their keys (H, G). The
// /quiz page has none of them (moved out of QuizQuestion.tsx).
import React, { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui";
import type { QuizActions } from "@/lib/quiz/useQuizSession";
import type { Phase, QuizSession } from "@/lib/quiz/types";
import { StudyGuideDrawer } from "./StudyGuideDrawer";
import { PageFooter, QuestionFooter, SessionTop, type QuizConceptSummary } from "./QuestionChrome";
import {
  hintLadder,
  hintSlotState,
  kitKindOf,
  scaffoldHint,
  skipSlotState,
  type HintRung,
  type ItemView,
  type Primary,
  type ScaffoldHint,
} from "./questionView";

/** Whether the hint panel is open. A new item closes it, so focus/rubric from
 *  the previous stem cannot linger beside a different question: reset during
 *  render, the way React adjusts state to a changed input, never after. */
function useHintOpen(cursor: number) {
  const [hintOpen, setHintOpen] = useState(false);
  const [hintCursor, setHintCursor] = useState(cursor);
  if (hintCursor !== cursor) {
    setHintCursor(cursor);
    setHintOpen(false);
  }
  return [hintOpen, setHintOpen] as const;
}

/**
 * W7.5: Bastani-lite client ladder (H0→H1→H2). Scaffold only — never POSTs
 * loop /hint. Each "More help" reveals one rung; Study guide stays leak-safe.
 */
export function HintPanel({ hint, onOpenGuide }: { hint: ScaffoldHint; onOpenGuide: () => void }) {
  const ladder = hintLadder(hint);
  const [visible, setVisible] = useState(1);
  const shown = ladder.slice(0, Math.min(visible, ladder.length));
  const canClimb = visible < ladder.length;
  return (
    <aside
      id="quiz-hint-panel"
      className="card quiz-question__hint-panel"
      data-testid="quiz-hint-panel"
      aria-label="Question scaffolding"
    >
      <ol className="quiz-question__hint-ladder" data-testid="quiz-hint-ladder">
        {shown.map((rung: HintRung) => (
          <li
            key={rung.id}
            className="quiz-question__hint-rung"
            data-testid={`quiz-hint-rung-${rung.id}`}
            data-rung={rung.id}
          >
            <span className="quiz-question__hint-rung-title label-micro">{rung.title}</span>
            <p className="quiz-question__hint-rung-body body-serif">{rung.body}</p>
          </li>
        ))}
      </ol>
      <div className="quiz-question__hint-actions">
        {canClimb && (
          <Button
            variant="link"
            size="sm"
            data-testid="quiz-hint-more"
            onClick={() => setVisible(n => Math.min(ladder.length, n + 1))}
          >
            More help
          </Button>
        )}
        <Button
          variant="link"
          size="sm"
          data-testid="quiz-hint-open-guide"
          onClick={onOpenGuide}
        >
          Open study guides
        </Button>
      </div>
    </aside>
  );
}

/**
 * What only the Tutor's embedded run draws (its design): Hint (a client
 * scaffold, W7.5), the Study guide drawer and Skip, with their keys (H, G).
 * The /quiz page has none of them: every field here is inert there.
 */
export function useEmbeddedTools({
  embedded,
  session,
  view,
  busy,
  concept,
  actions,
  closeAsk,
}: {
  embedded: boolean;
  session: QuizSession;
  view: ItemView;
  busy: boolean;
  concept: QuizConceptSummary;
  actions: QuizActions;
  closeAsk: () => void;
}) {
  const { phase, cursor, items } = session;
  const guideRef = useRef<HTMLButtonElement>(null);
  const hintRef = useRef<HTMLButtonElement>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [hintOpen, setHintOpen] = useHintOpen(cursor);
  const sessionMode = session.config.sessionMode ?? "practice";
  const skip = skipSlotState({ phase, busy, cursor, total: items.length, hasVerdict: view.verdict != null });
  const hintState = hintSlotState({ phase, busy, sessionMode, hasItem: Boolean(view.item) });
  const hint = embedded ? hintState : { ...hintState, enabled: false };
  const kitKind = view.format === "short_answer" ? kitKindOf(view.item?.question.interaction) : null;
  const scaffold = scaffoldHint({
    conceptName: concept.name,
    conceptTested: view.item?.question.concept_tested,
    format: view.format,
    ...(kitKind ? { [kitKind]: true } : {}),
  });
  const openGuide = useCallback(() => {
    if (!embedded) return;
    closeAsk();
    setHintOpen(false);
    setGuideOpen(true);
  }, [embedded, closeAsk, setHintOpen]);
  const toggleHint = useCallback(() => {
    if (!hint.enabled) return;
    closeAsk();
    setGuideOpen(false);
    setHintOpen(open => !open);
  }, [hint.enabled, closeAsk, setHintOpen]);
  const onSkip = useCallback(() => {
    if (skip.targetIndex == null) return;
    actions.goTo?.(skip.targetIndex);
  }, [actions, skip.targetIndex]);
  const closeTools = useCallback(() => {
    setGuideOpen(false);
    setHintOpen(false);
  }, [setHintOpen]);
  return {
    guideRef, hintRef, guideOpen: embedded && guideOpen, setGuideOpen, hint,
    hintShown: hintOpen && hint.enabled, scaffold, skip, openGuide, toggleHint, onSkip, closeTools,
  };
}

type EmbeddedTools = ReturnType<typeof useEmbeddedTools>;

/** The footer: Leave | pager | Submit on /quiz; the action bar in the Tutor. */
export function footerFor({ embedded, phase, actions, pager, primary, tools }: {
  embedded: boolean;
  phase: Phase;
  actions: QuizActions;
  pager: React.ReactNode;
  primary: Primary | undefined;
  tools: EmbeddedTools;
}) {
  if (!embedded) return <PageFooter phase={phase} actions={actions} pager={pager} primary={primary} />;
  return (
    <QuestionFooter
      pager={pager}
      primary={primary}
      hint={tools.hint}
      hintOpen={tools.hintShown}
      onToggleHint={tools.toggleHint}
      hintRef={tools.hintRef}
      skip={tools.skip}
      onSkip={tools.onSkip}
      onOpenGuide={tools.openGuide}
      guideRef={tools.guideRef}
    />
  );
}

/** The embedded run's status strip and Study guide drawer; nothing on /quiz. */
export function embeddedChrome({
  embedded, phase, actions, concept, position, quizLength, examRemainingSec, tools, userId, courseId,
}: {
  embedded: boolean;
  phase: Phase;
  actions: QuizActions;
  concept: QuizConceptSummary;
  position: number;
  quizLength: number;
  examRemainingSec: number | null;
  tools: EmbeddedTools;
  userId: string;
  courseId: string | null;
}): { sessionTop: React.ReactNode; guideDrawer: React.ReactNode } {
  if (!embedded) return { sessionTop: null, guideDrawer: null };
  return {
    sessionTop: (
      <SessionTop
        phase={phase}
        actions={actions}
        concept={concept}
        position={position}
        quizLength={quizLength}
        examRemainingSec={examRemainingSec}
      />
    ),
    guideDrawer: (
      <StudyGuideDrawer
        open={tools.guideOpen}
        onClose={() => tools.setGuideOpen(false)}
        userId={userId}
        conceptName={concept.name}
        courseId={courseId}
        courseLabel={concept.courseCode || undefined}
        returnFocusTo={tools.guideRef}
      />
    ),
  };
}
