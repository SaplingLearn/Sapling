/**
 * The quiz v2 client — thin wrappers over `/api/quiz/v2`
 * (`backend/routes/quiz_v2.py`, `docs/design/quiz-v2.md` §7).
 *
 * Two things here are not thin, and both are load-bearing:
 *
 * **The SSE reader.** `POST /sessions` answers with the session's id before
 * any question exists (handoff §10.3), and the generation is followed on
 * `GET /sessions/{id}/events`: the four steps as they finish, and each
 * question as it is verified. This reads it with `fetch` + a
 * `ReadableStream` rather than `EventSource`, so it sends credentials the
 * way the rest of the app does and is cancelled with an `AbortSignal`.
 *
 * **`client_request_id`.** Every answer carries one, generated once per
 * attempt and REUSED on retry. The backend returns the stored result for a
 * matching id instead of a 409, so a flaky network costs a student nothing.
 * Generating a fresh id on retry would defeat the whole mechanism, which is
 * why it is minted by the caller and threaded through rather than created
 * here.
 */

import { API_URL, fetchJSON } from "@/lib/api";
import { findBlockEnd } from "@/lib/sse";
import type { QuizV2ReviewPlan } from "@/components/quizV2/QuizV2Reviews";
import type {
  QuizV2AnswerRequest,
  QuizV2AnswerResult,
  QuizV2Config,
  QuizV2Created,
  QuizV2GenerateRequest,
  QuizV2GenerationFrame,
  QuizV2Hint,
  QuizV2Item,
  QuizV2ItemSource,
  QuizV2SourceSet,
  QuizV2SourceSetKind,
  QuizV2SourceSetSummary,
  QuizV2Resumable,
  QuizV2RetrySet,
  QuizV2Session,
  QuizV2SessionView,
  QuizV2Setup,
  QuizV2Summary,
} from "./types";

const BASE = "/api/quiz/v2";

/** Every path carries the student's id, which `require_self` checks against
 *  the session (§7). A forged value is a 403, never someone else's quiz. */
const withUser = (path: string, userId: string, extra?: Record<string, string>) => {
  const params = new URLSearchParams({ user_id: userId, ...(extra ?? {}) });
  return `${BASE}${path}?${params.toString()}`;
};

/** `GET /config` — the same for every student, so it is fetched once and the
 *  whole type picker is drawn from it. Never enumerate the 26 keys in a
 *  component: a type added to the catalog would then need a frontend edit to
 *  appear. */
export const fetchQuizV2Config = (userId: string): Promise<QuizV2Config> =>
  fetchJSON<QuizV2Config>(withUser("/config", userId));

/** `GET /setup` — concept tiles from the learner model. Read-only, so opening
 *  Setup and changing your mind costs nothing. */
export function fetchQuizV2Setup(
  userId: string,
  opts: { courseId?: string | null; concepts?: string[]; from?: string | null } = {},
): Promise<QuizV2Setup> {
  const params = new URLSearchParams({ user_id: userId });
  if (opts.courseId) params.set("course_id", opts.courseId);
  if (opts.from) params.set("from", opts.from);
  // Repeated, not comma-joined: FastAPI reads `concepts` as a list of query
  // values, and a comma-joined string would arrive as one concept named
  // "a,b,c".
  for (const id of opts.concepts ?? []) params.append("concepts", id);
  return fetchJSON<QuizV2Setup>(`${BASE}/setup?${params.toString()}`);
}


/**
 * `POST /sessions` — open a quiz (handoff §10.3).
 *
 * Answers as soon as the session row and its plan exist. Nothing has been
 * written yet: the caller goes to the session's own page and follows the
 * generation from there, so a reload in the middle of it loses nothing.
 */
export const createQuizV2Session = (
  userId: string,
  body: QuizV2GenerateRequest,
): Promise<QuizV2Created> =>
  fetchJSON<QuizV2Created>(withUser("/sessions", userId), {
    method: "POST",
    body: JSON.stringify(body),
  });

/** `GET /sessions/{id}/items` — the questions written so far, without keys.
 *  Asked for each time the stream says another one is ready. */
export const fetchQuizV2ReadyItems = (
  userId: string,
  sessionId: string,
): Promise<{ items: QuizV2Item[] }> =>
  fetchJSON<{ items: QuizV2Item[] }>(withUser(`/sessions/${sessionId}/items`, userId));

/**
 * `GET /sessions/{id}/events` — a generation, replayed from the start and
 * then followed, yielding each frame as it arrives (§6.1).
 *
 * An async generator rather than a callback so the caller can `for await`
 * and keep its own state in one place, and so cancelling is just breaking
 * out of the loop.
 *
 * The server reads the frames off what generation has recorded, so opening
 * this late — after a reload, in a second tab — tells the same story.
 *
 * A stream that ends without `ready` or `error` yields a synthetic error
 * rather than returning quietly: the loading screen's only exit is a
 * terminal frame, and a silent return leaves it spinning forever.
 */
export async function* followQuizV2Generation(
  userId: string,
  sessionId: string,
  signal?: AbortSignal,
): AsyncGenerator<QuizV2GenerationFrame> {
  // `API_URL` from `lib/api`, which is deliberately EMPTY: the API is
  // reached same-origin through the `/api` rewrite, and a cross-origin
  // `NEXT_PUBLIC_API_URL` fetch drops the `sapling_session` cookie. This
  // call bypasses `fetchJSON` only because it must not `res.json()` a
  // stream — not because it gets to pick its own origin.
  const res = await fetch(
    `${API_URL}${withUser(`/sessions/${sessionId}/events`, userId)}`,
    { credentials: "include", headers: { Accept: "text/event-stream" }, signal },
  );

  if (!res.ok || !res.body) {
    yield {
      event: "error",
      code: res.status === 404 ? "QUIZ_V2_SESSION_NOT_FOUND" : "QUIZ_V2_GENERATION_FAILED",
      // A session that is not there will not be there on a second try.
      retryable: res.status !== 404,
    };
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawTerminal = false;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by a BLANK LINE. Split on that, never on
      // a single "\n": a chunk can arrive mid-frame, and parsing half a
      // JSON object would throw away a step the student is waiting to see.
      //
      // A blank line is "\r\n\r\n" as often as "\n\n" — the wire format
      // allows either, and `sse_starlette`, which serves this stream,
      // writes CRLF. `findBlockEnd` is the app's one answer to where a
      // frame ends (`lib/sse.ts`, which the upload and tutor streams read
      // through); asking for "\n\n" here was a second answer that
      // disagreed with it, and in a CRLF stream it matched nothing at all.
      let split = findBlockEnd(buffer);
      while (split !== -1) {
        const raw = buffer.slice(0, split);
        buffer = buffer.slice(split + (buffer.startsWith("\r\n\r\n", split) ? 4 : 2));
        const frame = parseFrame(raw);
        if (frame) {
          sawTerminal =
            sawTerminal || frame.event === "ready" || frame.event === "error";
          yield frame;
        }
        split = findBlockEnd(buffer);
      }
    }
  } finally {
    // Breaking out of the loop (a student who left the screen) must not leave
    // the connection open.
    reader.cancel().catch(() => undefined);
  }

  if (!sawTerminal) {
    yield {
      event: "error",
      code: "QUIZ_V2_GENERATION_FAILED",
      retryable: true,
    };
  }
}

/** One `data:` line as a frame, or null for anything else (comments,
 *  keep-alives, a line we cannot parse). An unreadable frame is skipped
 *  rather than thrown: one bad line must not end a generation that is
 *  otherwise working. */
export function parseFrame(raw: string): QuizV2GenerationFrame | null {
  // Lines break with CRLF, LF or a bare CR, by the same rule as the frame
  // separator above; splitting on "\n" alone leaves a CR on the end of the
  // JSON (harmless, `trim` eats it) but makes a CR-only stream one line.
  const line = raw.split(/\r\n|\n|\r/).find((l) => l.startsWith("data:"));
  if (!line) return null;
  try {
    const parsed = JSON.parse(line.slice(5).trim()) as QuizV2GenerationFrame;
    return parsed && typeof parsed.event === "string" ? parsed : null;
  } catch {
    return null;
  }
}

/** §16: what is due to be tested again (`GET /reviews`). */
export const fetchQuizV2Reviews = (
  userId: string,
  opts: { courseId?: string | null } = {},
): Promise<QuizV2ReviewPlan> =>
  fetchJSON<QuizV2ReviewPlan>(
    withUser("/reviews", userId) +
      (opts.courseId ? `&course_id=${encodeURIComponent(opts.courseId)}` : ""),
  );

export const fetchQuizV2Session = (
  userId: string,
  sessionId: string,
): Promise<QuizV2SessionView> =>
  fetchJSON<QuizV2SessionView>(withUser(`/sessions/${sessionId}`, userId));

export const startQuizV2Session = (
  userId: string,
  sessionId: string,
  stopwatchOn?: boolean,
): Promise<QuizV2Session> =>
  fetchJSON<QuizV2Session>(withUser(`/sessions/${sessionId}/start`, userId), {
    method: "POST",
    body: JSON.stringify({ stopwatch_on: stopwatchOn }),
  });

/**
 * The stopwatch heartbeat (§9.5): every 15 s and on blur.
 *
 * Fire-and-forget on purpose. The server clamps what it is told, the next
 * beat corrects a dropped one, and surfacing a failed heartbeat would
 * interrupt a student mid-question over a number that self-heals.
 */
export const sendQuizV2Stopwatch = (
  userId: string,
  sessionId: string,
  body: { elapsed_ms: number; per_item?: Record<string, number>; paused?: boolean },
): Promise<{ elapsed_ms: number }> =>
  fetchJSON<{ elapsed_ms: number }>(
    withUser(`/sessions/${sessionId}/stopwatch`, userId),
    { method: "POST", body: JSON.stringify(body) },
  );

/** `PATCH /sessions/{id}/progress`: keep the answer being written, so a
 *  refresh or a Leave restores it (§6.9, §9.2). An empty draft clears it. */
export const saveQuizV2Progress = (
  userId: string,
  sessionId: string,
  body: { item_id: string; draft: Record<string, unknown>; wager?: string | null; version?: number },
): Promise<{ saved: boolean; version: number }> =>
  fetchJSON<{ saved: boolean; version: number }>(
    withUser(`/sessions/${sessionId}/progress`, userId),
    { method: "PATCH", body: JSON.stringify(body) },
  );

export const answerQuizV2Item = (
  userId: string,
  itemId: string,
  body: QuizV2AnswerRequest,
): Promise<QuizV2AnswerResult> =>
  fetchJSON<QuizV2AnswerResult>(withUser(`/items/${itemId}/answer`, userId), {
    method: "POST",
    body: JSON.stringify(body),
  });

export const fetchQuizV2Hint = (
  userId: string,
  itemId: string,
  rung: number,
): Promise<QuizV2Hint> =>
  fetchJSON<QuizV2Hint>(withUser(`/items/${itemId}/hint`, userId), {
    method: "POST",
    body: JSON.stringify({ rung }),
  });

export const skipQuizV2Item = (
  userId: string,
  itemId: string,
  body: { hints_taken: number; last_position: number; version?: number },
): Promise<{ returning: boolean; position: number; version?: number }> =>
  fetchJSON(withUser(`/items/${itemId}/skip`, userId), {
    method: "POST",
    body: JSON.stringify(body),
  });

/** §5.4: "I got it" / "I missed it" on an ungraded answer. Stored for the
 *  score and for calibration; never evidence, and the response says so. */
export const selfAssessQuizV2Item = (
  userId: string,
  itemId: string,
  gotIt: boolean,
): Promise<{ got_it: boolean }> =>
  fetchJSON(withUser(`/items/${itemId}/self-assess`, userId), {
    method: "POST",
    body: JSON.stringify({ got_it: gotIt }),
  });

export const reportQuizV2Item = (
  userId: string,
  itemId: string,
  body: { reason: string; note?: string },
): Promise<{ reported: boolean; excluded_from_mastery: boolean }> =>
  fetchJSON(withUser(`/items/${itemId}/report`, userId), {
    method: "POST",
    body: JSON.stringify(body),
  });

/**
 * The material this question was written from (§9.2's study-guide drawer).
 *
 * Fetched per item rather than carried on it: the passages are several
 * paragraphs each, every session would pay for all of them, and most
 * students never press G. It is also not a key — the server reads the
 * item's source chunks and never its answer — so arriving late costs the
 * student nothing.
 */
export const fetchQuizV2ItemSource = (
  userId: string,
  itemId: string,
): Promise<QuizV2ItemSource> =>
  fetchJSON<QuizV2ItemSource>(withUser(`/items/${itemId}/source`, userId));

/**
 * §6.8: open a set over the student's own files and read them.
 *
 * The read is part of THIS request rather than a job to poll: the whole
 * flow is "pick files, see what was on them", and a set that answered
 * `reading` and then filled in silently would need a poll this screen
 * does not have. It is slow on purpose, and the screen says so.
 */
export const createQuizV2SourceSet = (
  userId: string,
  body: { kind: QuizV2SourceSetKind; document_ids: string[]; course_id?: string | null },
): Promise<QuizV2SourceSet> =>
  fetchJSON<QuizV2SourceSet>(withUser("/source-sets", userId), {
    method: "POST",
    body: JSON.stringify(body),
  });

/** The student's own past sets and the practice made from each (§6.8). */
export const fetchQuizV2SourceSets = (
  userId: string,
  courseId?: string | null,
): Promise<{ sets: QuizV2SourceSetSummary[] }> =>
  fetchJSON(withUser("/source-sets", userId, courseId ? { course_id: courseId } : undefined));

export const fetchQuizV2SourceSet = (
  userId: string,
  setId: string,
): Promise<QuizV2SourceSet> =>
  fetchJSON<QuizV2SourceSet>(withUser(`/source-sets/${setId}`, userId));

/**
 * Which questions the student wants practised (§6.8's Blueprint screen).
 *
 * Sent rather than held in the browser: they untick here and generate on
 * the next screen, and a reload between the two must not quietly put back
 * the questions they just removed.
 */
export const updateQuizV2SourceSet = (
  userId: string,
  setId: string,
  excluded: string[],
): Promise<QuizV2SourceSet> =>
  fetchJSON<QuizV2SourceSet>(withUser(`/source-sets/${setId}`, userId), {
    method: "PATCH",
    body: JSON.stringify({ excluded }),
  });

export const sendQuizV2DialogueTurn = (
  userId: string,
  itemId: string,
  text: string,
  /** The conversation before this turn: context for the classmate only. */
  transcript: { speaker: string; text: string }[] = [],
): Promise<{ reply: string; turn: number; remaining: number; can_continue: boolean }> =>
  fetchJSON(withUser(`/items/${itemId}/dialogue`, userId), {
    method: "POST",
    body: JSON.stringify({ text, transcript }),
  });

export const fetchQuizV2RetrySet = (
  userId: string,
  sessionId: string,
): Promise<QuizV2RetrySet> =>
  fetchJSON<QuizV2RetrySet>(withUser(`/sessions/${sessionId}/retry`, userId), {
    method: "POST",
  });

export const completeQuizV2Session = (
  userId: string,
  sessionId: string,
): Promise<QuizV2Summary> =>
  fetchJSON<QuizV2Summary>(withUser(`/sessions/${sessionId}/complete`, userId), {
    method: "POST",
  });

export const abandonQuizV2Session = (
  userId: string,
  sessionId: string,
): Promise<QuizV2Session> =>
  fetchJSON<QuizV2Session>(withUser(`/sessions/${sessionId}/abandon`, userId), {
    method: "POST",
  });

/** §9.6: the Study hub's "Resume quiz" card. Exempt from the `hide_quiz`
 *  gate, because hiding the nav row must not discard a half-done session. */
export const fetchQuizV2Resume = (
  userId: string,
  courseId?: string | null,
): Promise<QuizV2Resumable> =>
  fetchJSON(
    withUser("/resume", userId, courseId ? { course_id: courseId } : undefined),
  );

export const fetchQuizV2History = (
  userId: string,
  opts: { courseId?: string | null; limit?: number } = {},
): Promise<{ sessions: QuizV2Session[] }> => {
  const extra: Record<string, string> = {};
  if (opts.courseId) extra.course_id = opts.courseId;
  if (opts.limit) extra.limit = String(opts.limit);
  return fetchJSON(withUser("/history", userId, extra));
};

/** One past session, keys revealed — the session is over and every item has
 *  been answered, so showing the key teaches rather than leaks. */
export const fetchQuizV2HistoryDetail = (
  userId: string,
  sessionId: string,
): Promise<QuizV2SessionView> =>
  fetchJSON<QuizV2SessionView>(withUser(`/history/${sessionId}`, userId));

/**
 * A fresh idempotency token for one answer attempt.
 *
 * Minted by the CALLER and reused across retries of the same attempt — a
 * fresh id on retry would make the second POST a different submission and
 * earn a 409 instead of the stored result.
 */
export function newClientRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `qr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
