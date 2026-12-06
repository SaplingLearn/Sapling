import { fetchJSON } from './client';
import { type ChatResult, consumeChatStream, type StreamChatHandlers } from './stream';
import { type AskOrigin, askOriginFields, type QuizAskOrigin, quotedQuestionFields } from '@/lib/askOrigin';
import type { WithCrisisSupport } from '@/lib/crisisSupport';
import type { SessionKind } from '@/lib/loopStatusTypes';
import type { LoopExamResult } from '@/lib/loopExam';
import type { TutorActivityRow } from '@/lib/tutorActivity';

// The legacy tutor turn: start-session, chat and their streamed twins, plus
// session listing/rename/resume — backend/routes/learn.py over
// services/tutor/. The learning-loop routes live in ./loop.
// Quiz lives in `lib/quiz/api.ts` — its own client over all six quiz endpoints.

export type ModelPref = 'smart' | 'fast';

// A session's origin (the quiz's and a study guide's Ask) and a chat turn's
// quoted quiz question: their types and request fields live in lib/askOrigin.ts.
export type { AskOrigin, GuideAskOrigin, QuizAskOrigin } from '@/lib/askOrigin';

export const startSession = (
  userId: string,
  topic: string,
  mode: string,
  courseId?: string,
  useSharedContext = true,
  modelPref?: ModelPref,
  quizAsk?: AskOrigin,
  /** Send to tutor's note, when `topic` is still its title (see startSessionStream). */
  fromNoteId?: string,
) =>
  // A crisis-support answer carries `crisis_support` and no session (session_id null),
  // or, on a note's title, the session with `crisis_support_alongside`.
  fetchJSON<{ session_id: string; initial_message: string; graph_state: any } & WithCrisisSupport>('/api/learn/start-session', {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      topic,
      mode,
      use_shared_context: useSharedContext,
      course_id: courseId,
      ...(modelPref ? { model_pref: modelPref } : {}),
      ...askOriginFields(quizAsk),
      ...(fromNoteId ? { from_note_id: fromNoteId } : {}),
    }),
  });

// One id per student turn (#761/#762): lib/turnId.ts.
export { newTurnId } from '@/lib/turnId';

export const sendChat = (
  sessionId: string,
  userId: string,
  message: string,
  mode: string,
  useSharedContext = true,
  modelPref?: ModelPref,
  turnId?: string,
  /** The quiz question this message quotes (the Ask panel's first message, #866 K12). */
  quote?: QuizAskOrigin,
) =>
  fetchJSON<{ reply: string; graph_update: any; mastery_changes: any[]; replayed?: boolean } & WithCrisisSupport>('/api/learn/chat', {
    method: 'POST',
    body: JSON.stringify({
      session_id: sessionId,
      user_id: userId,
      message,
      mode,
      use_shared_context: useSharedContext,
      ...(modelPref ? { model_pref: modelPref } : {}),
      ...(turnId ? { turn_id: turnId } : {}),
      ...quotedQuestionFields(quote),
    }),
  });

export const streamChat = (
  sessionId: string,
  userId: string,
  message: string,
  mode: string,
  useSharedContext = true,
  modelPref?: ModelPref,
  handlers: StreamChatHandlers = {},
  turnId?: string,
  /** The quiz question this message quotes (the Ask panel's first message, #866 K12). */
  quote?: QuizAskOrigin,
): Promise<ChatResult> => {
  return consumeChatStream(
    '/api/learn/chat/stream',
    {
      session_id: sessionId,
      user_id: userId,
      message,
      mode,
      use_shared_context: useSharedContext,
      ...(modelPref ? { model_pref: modelPref } : {}),
      ...(turnId ? { turn_id: turnId } : {}),
      ...quotedQuestionFields(quote),
    },
    handlers,
  );
};

export const startSessionStream = (
  userId: string,
  topic: string,
  mode: string,
  useSharedContext = true,
  courseId?: string,
  modelPref?: ModelPref,
  handlers: StreamChatHandlers = {},
  quizAsk?: AskOrigin,
  /**
   * Send to tutor's note (docs/safety/crisis-support.md), when `topic` is
   * still that note's title: the backend checks it against the student's own
   * note and, on a crisis match, starts the session with the card beside it
   * (`crisis_support_alongside`) instead of answering with the card alone.
   */
  fromNoteId?: string,
): Promise<ChatResult> => {
  return consumeChatStream(
    '/api/learn/start-session/stream',
    {
      user_id: userId,
      topic,
      mode,
      use_shared_context: useSharedContext,
      course_id: courseId,
      ...(modelPref ? { model_pref: modelPref } : {}),
      ...askOriginFields(quizAsk),
      ...(fromNoteId ? { from_note_id: fromNoteId } : {}),
    },
    handlers,
  );
};

export interface Session {
  id: string;
  topic: string;
  mode: string;
  course_id: string | null;
  started_at: string;
  ended_at: string | null;
  message_count: number;
  is_active: boolean;
  /** A learning-loop session the student can still resume (no close yet). */
  loop_open?: boolean; kind?: SessionKind; plan_id?: string | null; // Tutor hierarchy: plan | chat | session, its plan
  summary_line?: string | null; // code-built row line ("Reached Proficient")
}

export const getSessions = (userId: string, limit = 10) =>
  fetchJSON<{ sessions: Session[] }>(`/api/learn/sessions/${userId}?limit=${limit}`);

export const deleteSession = (sessionId: string, userId: string) =>
  fetchJSON<{ deleted: boolean }>(
    `/api/learn/sessions/${sessionId}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );

export const renameSession = (sessionId: string, userId: string, topic: string) =>
  fetchJSON<{ updated: boolean; session: { id: string; topic: string } }>(
    `/api/learn/sessions/${sessionId}`,
    { method: 'PATCH', body: JSON.stringify({ user_id: userId, topic }) }
  );

export const resumeSession = (sessionId: string) => fetchJSON<{
    session: { id: string; user_id: string; topic: string; mode: string; course_id: string | null; started_at: string; ended_at: string | null; loop?: boolean;
      /** A plan's practice exam, taken: its results (present only then). */
      practice_exam_results?: LoopExamResult[] };
    messages: { id: string; role: string; content: string; created_at: string; activity?: TutorActivityRow[]; attachments?: { id: string; name: string }[] }[];
  }>(`/api/learn/sessions/${sessionId}/resume`);
