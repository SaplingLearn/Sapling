"use client";
// The kinds answered in the chat (registry `places` has `chat`): a practice
// set is a short quiz taken right under the reply that made it (ChatQuiz),
// a flashcard deck the cards that turn made, flipped and rated in place in
// Flashcards' own review; the whole deck opens beside the chat. Each is drawn
// from its stored row, so a reload shows it again where it was.
import React, { useEffect, useState } from "react";
import { Review } from "@/components/flashcards/review/Review";
import type { Card } from "@/components/flashcards/home/flashcardsModel";
import type { ChatArtifactRow } from "@/lib/api";
import { getAttempt } from "@/lib/quiz/api";
import type { AttemptDetail } from "@/lib/quiz/types";
import { buildQuizHref } from "@/lib/quiz/source";
import { BUBBLE, ChatIndent, TUTOR_ROW, TutorMark } from "@/components/chat/ChatPanel";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { ARTIFACT_KINDS } from "@/lib/artifactKinds";
import { linkPracticeAttempt } from "../../chat/artifacts/api";
import type { Artifact } from "../../chat/artifacts/model";
import { ChatQuiz, QuizStatus, QuizSummary } from "./ChatQuiz";
import { CHAT_QUIZ_COPY, CHAT_QUIZ_MAX } from "./chatQuizModel";
import { QuestionActions } from "../../question/QuestionCard";
import { TURN_ACTIONS_ROW } from "../../TeachActions";
import { SectionAction } from "../SectionAction";

/** A deck made in the chat shows at most this many cards there. */
export const CHAT_CARDS_MAX = 6;

export const CHAT_CARDS_COPY = { all: "Open the whole deck" } as const;

const text = (v: unknown) => (typeof v === "string" ? v : "");
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

/** This page's links, by row: a remount (the log re-read) goes on with the
 *  quiz it started rather than writing another. */
const LINKED = new Map<string, string>();

/** The set's quiz as the chat last saw it. */
type Stage = { kind: "run"; resume: string | null } | { kind: "offer" } | { kind: "read" } | { kind: "done"; detail: AttemptDetail } | { kind: "idle" };

function useStage(row: ChatArtifactRow, attemptId: string | null, live: boolean, answerable: boolean): [Stage, (s: Stage) => void] {
  const fresh: Stage = !answerable ? { kind: "idle" } : live ? { kind: "run", resume: null } : { kind: "offer" };
  const [stage, setStage] = useState<Stage>(attemptId ? { kind: "read" } : fresh);
  useEffect(() => {
    if (!attemptId) return;
    let on = true;
    getAttempt(attemptId).then((d) => {
      if (!on) return;
      if (d.status === "completed") setStage({ kind: "done", detail: d });
      else if (d.resumable && answerable) setStage({ kind: "run", resume: attemptId });
      else setStage(answerable ? { kind: "offer" } : { kind: "idle" });
    }, () => { if (on) setStage({ kind: "idle" }); });
    return () => { on = false; };
  }, [attemptId, answerable, row.id]);
  return [stage, setStage];
}

/** A practice set made in the chat, taken there. `live`: made on this screen
 *  (it starts at once); `answerable`: the chat takes answers (not a transcript). */
export function ChatPractice({ row, userId, live, answerable, back }: {
  row: ChatArtifactRow; userId: string; live: boolean; answerable: boolean; back: string;
}) {
  const concepts = ids(row.content?.concept_ids).slice(0, 1);
  const name = text(row.content?.concept_name);
  const attemptId = LINKED.get(row.id) ?? (text(row.content?.attempt_id) || null);
  const [stage, setStage] = useStage(row, attemptId, live, answerable);
  if (concepts.length === 0) return null;
  const names = new Map([[concepts[0], name]]);
  const link = (attempt: string) => {
    if (LINKED.get(row.id) === attempt) return;
    LINKED.set(row.id, attempt);
    // the quiz is saved in Quiz either way; only the chat's way back to it is lost
    linkPracticeAttempt(userId, row.id, attempt).catch(() => {});
  };
  const body = (() => {
    switch (stage.kind) {
      case "read": return <QuizStatus testId="chat-quiz-reading" text={CHAT_QUIZ_COPY.label.practice} />;
      case "run":
        return <ChatQuiz userId={userId} mode="practice" concepts={concepts} names={names} courseId={row.course_id ?? null}
          perConcept={CHAT_QUIZ_MAX} back={back} resumeId={stage.resume} onAttempt={link} />;
      case "done": {
        const d = stage.detail;
        return <QuizSummary lines={[CHAT_QUIZ_COPY.score(d.score ?? 0, d.total ?? 0)]}
          reviewHref={buildQuizHref({ concept: concepts[0] }, { kind: "link", returnTo: back })} />;
      }
      case "offer":
        return (
          <div className={TUTOR_ROW} data-testid="chat-quiz-offer">
            <TutorMark />
            <p className={cn(BUBBLE, "m-0")}>{CHAT_QUIZ_COPY.ready(CHAT_QUIZ_MAX, name)}</p>
            <QuestionActions submit={{ label: CHAT_QUIZ_COPY.start, disabled: false, onClick: () => setStage({ kind: "run", resume: null }), testId: "chat-quiz-start" }} />
          </div>
        );
      default: return null;
    }
  })();
  // the quiz's turns are the log's own (each at a tutor turn's width), so no indent of its own
  return body && <div className="flex w-full flex-col" data-testid="chat-practice" data-artifact-id={row.id}>{body}</div>;
}

const NO_RATED = () => {};

/** The cards a turn made, as the deck read them (none until the deck is read,
 *  or once they are all deleted), at most CHAT_CARDS_MAX. */
export function madeCards(row: ChatArtifactRow, deck: Artifact | undefined): Card[] {
  const made = new Set(ids(row.content?.card_ids));
  return deck?.kind === "flashcards" ? deck.cards.filter((c) => made.has(c.id)).slice(0, CHAT_CARDS_MAX) : [];
}

/** The cards a chat made, flipped and rated in place (Flashcards' review, in
 *  its chat size: no delete, no shortcut line, and only the card itself
 *  takes keys, so the composer keeps its own); the whole deck opens beside
 *  the chat. */
export function ChatCards({ row, initial, onOpen }: { row: ChatArtifactRow; initial: Card[]; onOpen: () => void }) {
  // keyed on its cards by the caller, so a re-read deck starts it again
  const [cards, setCards] = useState<Card[]>(initial);
  if (cards.length === 0) return null;
  return (
    <ChatIndent>
      <div className="flex w-full flex-col gap-3" data-testid="chat-cards" data-artifact-id={row.id}>
        <Review deck={cards} accent="var(--c-rust)" fromHome={false} onRated={NO_RATED}
          onDeleted={(id) => setCards((d) => d.filter((c) => c.id !== id))} embedded={{ href: null, inChat: true }} />
        <div className={TURN_ACTIONS_ROW}>
          <SectionAction testId="chat-cards-all" onClick={onOpen} icon={<Icon name={ARTIFACT_KINDS.flashcards.icon} size={16} />} label={CHAT_CARDS_COPY.all} />
        </div>
      </div>
    </ChatIndent>
  );
}
