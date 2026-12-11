/**
 * "Pick up where you left off": three link cards on the Study hub, one per
 * tool, ALWAYS filled (owner, 2026-12-11: the row read as empty with one
 * card). Each slot shows what the student has open in that tool, and when
 * there is nothing open, the next thing to start there. Every card comes from
 * a record the hub has already read: no read of its own.
 *
 *   quiz ... the course's unfinished quiz v2 session (`GET /api/quiz/v2/resume`),
 *            else the last finished one's summary (a v2 session; an older quiz
 *            has no summary page), else a new quiz on the page's scope
 *   guide .. the guide for the selected exam (else the course's newest): part
 *            read, then not started / read through / still being written,
 *            else a new guide for the exam
 *   chat ... the course's newest Clov chat (./setup/clovActivity.ts `lastChat`),
 *            else a chat about the "Do this next" concept, else the course's
 *            chats in the Tutor
 *   cards .. only in place of a hidden tool (hide_quiz, hide_tutor), so the
 *            row keeps three: the scope's flashcards
 */
import { historyTitle } from "@/lib/quizV2/history";
import type { QuizV2Resumable } from "@/lib/quizV2/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import { studyGuideReaderHref } from "@/lib/toolHrefs";
import { newSessionHref } from "../quizV2/launcher/launcherModel";
import type { ClovChat } from "./setup/clovActivity";
import { fmtWhen } from "./studyModel";
import { guideProgress, nextSectionText, readAction, type LastQuiz } from "./tiles/tilesModel";

export type PickUpKind = "quiz" | "guide" | "chat" | "cards";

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
    progress: scoreBar(last.score), href: last.href, testId: "pick-up-last-quiz",
  };
}

/** A guide part read: some sections read, not all. */
export function guideItem(guide: GuideCard | null): PickUpItem | null {
  if (!guide || guide.status !== "ready") return null;
  const { done, total } = guideProgress(guide);
  if (done === 0 || done >= total) return null;
  return {
    kind: "guide", label: `Continue: ${guide.title}`, title: guide.title,
    sub: nextSectionText(guide), progress: { done, total },
    // At the first section not read, as every other Continue opens it.
    href: studyGuideReaderHref(guide.id, { next: true }), testId: "pick-up-guide",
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

// ── when nothing is open: the next thing to start in each tool ─────────────

/** A score as the card's bar: tenths filled (60% fills 6 of 10). */
export function scoreBar(score: number | null | undefined): { done: number; total: number } | null {
  if (score == null) return null;
  return { done: Math.max(0, Math.min(10, Math.round(score / 10))), total: 10 };
}

/** A new quiz on what the page is scoped to ("Midterm Exam quiz"); `status`
 *  is the Quiz card's line ("Last score 60%", "5 concepts, no quiz yet"), and
 *  the bar is the last quiz's score when there was one. */
export function quizStartItem(scope: string, status: string, href: string, lastScore: number | null = null): PickUpItem {
  const title = `${scope} quiz`;
  return { kind: "quiz", label: `Start: ${title}`, title, sub: status, progress: scoreBar(lastScore), href, testId: "pick-up-quiz-start" };
}

/** A guide that is not part read: not started, read through, or still being
 *  written; `status` is the Study guide card's line ("3 sections, not started"). */
export function guideOpenItem(guide: GuideCard | null, status: string): PickUpItem | null {
  if (!guide) return null;
  const { done, total } = guideProgress(guide);
  const ready = guide.status === "ready";
  const verb = ready ? readAction(done, total).replace(/ reading$/, "") : "Open";
  return {
    kind: "guide", label: `${verb}: ${guide.title}`, title: guide.title, sub: status,
    progress: ready && total > 0 ? { done, total } : null,
    href: studyGuideReaderHref(guide.id, { next: done > 0 && done < total }), testId: "pick-up-guide-open",
  };
}

/** No guide yet: a new one, for the selected exam when there is one. */
export function guideNewItem(exam: { title: string } | null, href: string): PickUpItem {
  const title = exam ? `Guide for ${exam.title}` : "New study guide";
  return {
    kind: "guide", label: `New: ${title}`, title, sub: "Made from your lectures",
    progress: null, href, testId: "pick-up-guide-new",
  };
}

/** No chat yet: one about the concept to do next, else the course's chats. */
export function chatStartItem(concept: { name: string } | null, href: string): PickUpItem {
  const title = concept ? `Ask Clov about ${concept.name}` : "Ask Clov";
  return { kind: "chat", label: `Start: ${title}`, title, sub: "New chat", progress: null, href, testId: "pick-up-chat-start" };
}

/** The scope's flashcards, in place of a hidden tool; `status` is the
 *  Flashcards card's line ("5 to review · 24 cards", "No cards yet"). */
export function cardsItem(scope: string, status: string, href: string): PickUpItem {
  const title = `${scope} flashcards`;
  return { kind: "cards", label: `Open: ${title}`, title, sub: status, progress: null, href, testId: "pick-up-cards" };
}

/**
 * The row: quiz, guide, chat, each slot what is open there else its start
 * (the caller passes `null` for a hidden tool). A hidden tool's place goes to
 * the flashcards, so the row stays three wide while it can.
 */
export function pickUpItems(input: {
  quiz: PickUpItem | null;
  guide: PickUpItem | null;
  chat: PickUpItem | null;
  cards?: PickUpItem | null;
}): PickUpItem[] {
  const shown = [input.quiz, input.guide, input.chat].filter((x): x is PickUpItem => x !== null);
  if (shown.length < 3 && input.cards) shown.push(input.cards);
  return shown;
}
