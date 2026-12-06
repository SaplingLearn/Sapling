// The things answered in the conversation itself (the owner's "Tutor
// artifacts: what goes where", 2026-12-06).
import { tutorSessionHref } from "@/lib/returnTarget";
import { shownSessionId } from "../sessionView";

export { ChatCards, ChatPractice, madeCards } from "./ChatArtifacts";
export { ChatExam } from "./ChatExam";
export { examGreeting } from "./chatQuizModel";
export { useAnyRunOpen, useComposerClaim } from "./composerClaim";

/** What the log needs to take answers in the chat: who answers, whether the
 *  chat takes answers now (a live session, not a transcript), and where Quiz
 *  comes back to (the session on screen). */
export function inChatContextOf(userId: string, sessionId: string | null, transcript: { id: string } | null) {
  return { userId, answerable: !transcript, back: tutorSessionHref(shownSessionId(sessionId, transcript) ?? "") };
}

/** The practice exam handed over for this session, if any. */
export const examFor = <E extends { sid: string }>(exam: E | null, sessionId: string | null): E | null => (exam && exam.sid === sessionId ? exam : null);
