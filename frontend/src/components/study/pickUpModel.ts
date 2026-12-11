/**
 * "Pick up where you left off": up to three link cards on the Study hub, one
 * per tool the student has something open in. Each comes from a record the
 * hub has already read; a tool with nothing open has no card (never an empty
 * one), and the row is left out when all three are.
 *
 *   quiz ... the course's unfinished quiz v2 session (`GET /api/quiz/v2/resume`),
 *            else the last finished one's summary (the Quiz box's old "Last
 *            quiz" row, kept so the summary stays one press from the hub)
 *   guide .. the guide for the selected exam (else the course's newest) while
 *            it is part read
 *   chat ... the course's newest Clov chat (./setup/clovActivity.ts `lastChat`)
 */
import { historyTitle } from "@/lib/quizV2/history";
import type { QuizV2Resumable } from "@/lib/quizV2/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import { studyGuideReaderHref } from "@/lib/toolHrefs";
import { newSessionHref } from "../quizV2/launcher/launcherModel";
import type { ClovChat } from "./setup/clovActivity";
import { fmtWhen } from "./studyModel";
import { guideProgress, type LastQuiz } from "./tiles/tilesModel";

export type PickUpKind = "quiz" | "guide" | "chat";

export interface PickUpItem {
  kind: PickUpKind;
  /** The card's whole-link name: "Resume: Loops quiz". */
  label: string;
  title: string;
  /** "6 of 10 answered", "Section 2 of 3", "Clov chat, yesterday". */
  sub: string;
  /** Filled of total for the small bar; null: no bar. */
  progress: { done: number; total: number } | null;
  href: string;
  testId: string;
}

/** The unfinished quiz, opened where it was left; back to the hub after. */
export function quizResumeItem(found: QuizV2Resumable | null, courseId: string, returnTo: string): PickUpItem | null {
  const session = found?.session;
  const total = found?.progress?.total ?? 0;
  if (!session || total === 0) return null;
  const done = found?.progress?.answered ?? 0;
  const scope = historyTitle({ concepts: found?.concepts ?? [] });
  const title = session.title?.trim() || (scope === "Your quiz" ? scope : `${scope} quiz`);
  const back = new URLSearchParams({ from: "link", return: returnTo });
  return {
    kind: "quiz", label: `Resume: ${title}`, title, sub: `${done} of ${total} answered`,
    progress: { done, total }, href: newSessionHref(session.id, back, courseId), testId: "quiz-v2-resume",
  };
}

/** The last finished quiz's summary, when it has one to open. */
export function lastQuizItem(last: LastQuiz | null): PickUpItem | null {
  if (!last?.href) return null;
  const score = last.score === null ? "Finished" : `Scored ${last.score}%`;
  return {
    kind: "quiz", label: `Results: ${last.name}`, title: last.name,
    sub: last.when ? `${score} · ${last.when}` : score,
    progress: null, href: last.href, testId: "pick-up-last-quiz",
  };
}

/** A guide part read: some sections read, not all. */
export function guideItem(guide: GuideCard | null): PickUpItem | null {
  if (!guide || guide.status !== "ready") return null;
  const { done, total } = guideProgress(guide);
  if (done === 0 || done >= total) return null;
  return {
    kind: "guide", label: `Continue: ${guide.title}`, title: guide.title,
    sub: `Section ${done + 1} of ${total}`, progress: { done, total },
    href: studyGuideReaderHref(guide.id), testId: "pick-up-guide",
  };
}

/** The course's newest Clov chat (the Clov module's `lastChat`). */
export function chatItem(last: ClovChat | null | undefined, today: Date): PickUpItem | null {
  if (!last) return null;
  const title = last.topic.trim() || "Clov chat";
  const when = fmtWhen(last.startedAt, today);
  const day = /^(Today|Yesterday)$/.test(when) ? when.toLowerCase() : when;
  return {
    kind: "chat", label: `Open: ${title}`, title, sub: day ? `Clov chat, ${day}` : "Clov chat",
    progress: null, href: last.href, testId: "pick-up-chat",
  };
}

/** The row: quiz, guide, chat, each only when there is one. */
export function pickUpItems(input: {
  quiz: PickUpItem | null;
  guide: PickUpItem | null;
  chat: PickUpItem | null;
}): PickUpItem[] {
  return [input.quiz, input.guide, input.chat].filter((x): x is PickUpItem => x !== null);
}
