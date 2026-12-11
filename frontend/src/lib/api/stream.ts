import { API_URL } from './client';
import type { LoopCheckItem, LoopLearnerState } from './loop';
import { CHAT_START_EVENT_HANDLERS, type ChatStartHandlers } from '@/lib/chatStartEvents';
import type { WithCrisisSupport } from '@/lib/crisisSupport';
import { statusOf } from '@/lib/errorMessage';
import { type LoopBudgetNotice, loopBudgetNoticeOf } from '@/lib/loopBudget';
import { CHAT_ARTIFACT_EVENT_HANDLERS, type ChatArtifactHandlers } from '@/lib/loopStatusTypes';
import { createStreamPacer, type StreamPacer } from '@/lib/streamPacer';
import { TUTOR_ACTIVITY_EVENT_HANDLERS, type TutorActivityHandlers, type TutorActivityRow } from '@/lib/tutorActivity';
import type { GraphUpdate, MasteryChange } from '@/lib/types';

// The tutor/loop SSE chat plumbing: the stream ladder's error type and its
// fall-back decision, the handler surface every streamed turn takes, and the
// one consumer both the legacy tutor streams (./tutor) and the learning-loop
// streams (./loop) run through. Split out of lib/api.ts unchanged.

export interface GraphDelta {
  nodes: Record<string, Array<Record<string, unknown>>>;
  mastery_changes: MasteryChange[];
}

export interface ChatResult extends WithCrisisSupport {
  reply: string;
  graph_update: GraphUpdate;
  mastery_changes: MasteryChange[];
  session_id?: string;
  graph_state?: any;
  /** Learning loop (PKG-07): `reply` is the leak-stripped text; true when the
   *  strip changed it. `reply` is always the text to render (spec §13 A46). */
  leak_redacted?: boolean;
  /** The server already had this `turn_id`'s reply and replayed it (#761). */
  replayed?: boolean; /** The tutor's activity trail of this reply (lib/tutorActivity.ts), when it did something. */ activity?: TutorActivityRow[];
}

export interface StreamEvent {
  type: string;
  step: string;
  message: string;
  data?: Record<string, unknown> | null;
}

// Thrown from consumeChatStream on a mid-stream `error` event. Carries the
// backend's `request_id` (ADR 0009, stamped for Logfire correlation) as a
// property — not just baked into the message string — so a caller that
// wants to display or copy it (see DocumentUploadModal's "Reference:"
// pattern) doesn't have to re-parse the message text for it.
//
// `retryable` (#151a): the backend marks an error event retryable:false when
// graph/mastery tool writes already landed for the turn — re-running it (the
// ladder's JSON rung, or a transparent client retry) would re-apply those
// writes. Defaults to true so older backends / events without the field keep
// today's behavior.
export class ChatStreamError extends Error {
  requestId?: string;
  retryable: boolean;
  /** The `error` event's data, as an ApiError keeps its parsed body: a crisis
   *  card a streamed start's error carries rides here (`crisisSupportInError`,
   *  docs/safety/crisis-support.md; #866 K38), and so does a learning-loop turn
   *  the session refused mid-stream (`body.detail`, as an HTTP refusal reads).
   *  #866 K11: `code`/`resetAt` name the daily AI limit (lib/loopBudget.ts::aiLimitOf);
   *  `status` is the refusal's HTTP status when the event names one. */
  body?: Record<string, unknown> | null;
  code?: string;
  resetAt?: string;
  status?: number;
  constructor(message: string, requestId?: string, retryable = true, body?: Record<string, unknown> | null) {
    // Keep the full id here (correlation needs an exact match); a caller
    // that wants a short display form truncates it itself, same as
    // DocumentUploadModal's "Reference: {id.slice(0, 8)}…" pattern.
    super(requestId ? `${message} (ref: ${requestId})` : message);
    this.name = 'ChatStreamError';
    this.requestId = requestId;
    this.retryable = retryable;
    this.body = body;
  }
}

/**
 * The stream ladder's Rung-3 decision (#151a): may this failed stream turn
 * be transparently re-run through the non-streaming JSON route?
 *
 * false when:
 *  - the backend said so (`ChatStreamError.retryable === false` — tool
 *    writes landed; a re-run would double-apply them), or
 *  - the failure was an HTTP 413 (request too large / processing budget),
 *    422 (a request the server refuses, e.g. a message over its length cap)
 *    or 429 (rate limited: the JSON route spends the same per-student
 *    budget) — the JSON route fails the exact same way, so falling back
 *    just doubles the wait before the same error.
 *
 * Everything else (transport failures, idle timeouts, 5xx before any
 * token) stays retryable — the transparent JSON fallback is the whole
 * point of the ladder.
 */
/** Statuses the JSON route answers identically (see shouldFallBackToJson). */
const NO_JSON_FALLBACK = new Set([413, 422, 429]);

export function shouldFallBackToJson(err: unknown): boolean {
  if (err instanceof ChatStreamError) return err.retryable;
  const status = statusOf(err);
  return status === undefined || !NO_JSON_FALLBACK.has(status);
}

/** `onArtifact` / `onArtifactMaking`: a chat turn's artifact (ChatArtifactHandlers). */
export interface StreamChatHandlers extends ChatArtifactHandlers, TutorActivityHandlers, ChatStartHandlers {
  onToken?: (delta: string) => void;
  onGraphUpdate?: (delta: GraphDelta) => void;
  /** The tutor started a tool call (`step` = the tool's wire name, e.g.
   *  `search_course_materials`) — what it is doing before any text. */
  onProgress?: (step: string) => void;
  signal?: AbortSignal;
  // Learning-loop stream events (PKG-07; spec §9). The legacy tutor streams
  // never send them, so the legacy callers pass none of these.
  /** A46: discard EVERY token of this reply streamed so far; the full current
   *  text follows as tokens, and `done.reply` is always the final text. */
  onRetract?: (reason: string) => void;
  /** The turn's phase (`teach` | `check` | `hint` | `feedback`). */
  onPhase?: (phase: string) => void;
  onCheck?: (item: LoopCheckItem) => void;
  onHintOffer?: (rung: number) => void;
  onLearnerState?: (state: LoopLearnerState) => void;
  onBudget?: (notice: LoopBudgetNotice) => void;
}

const STREAM_IDLE_MS = 45_000;

/** The `ChatStreamError` a mid-stream `error` event throws. */
function streamErrorOf(ev: StreamEvent): ChatStreamError {
  const requestId = typeof ev.data?.request_id === 'string' ? ev.data.request_id : undefined;
  // Only an explicit false clears the flag — absent/other values keep
  // the default-true contract with older backends.
  const retryable = ev.data?.retryable !== false;
  const err = new ChatStreamError(ev.message || 'The tutor was interrupted.', requestId, retryable, ev.data);
  const { code, reset_at: resetAt, status, detail } = ev.data ?? {};
  if (typeof code === 'string') err.code = code;
  if (typeof resetAt === 'string') err.resetAt = resetAt;
  if (typeof status === 'number' && typeof detail === 'string') err.status = status;
  return err;
}

export type StreamEventHandler = (ev: StreamEvent, pacer: StreamPacer, h: StreamChatHandlers) => void;

/** Every event but `done` (which ends the turn): what each one does. An event
 *  type not listed here is ignored. */
const STREAM_EVENT_HANDLERS = new Map<string, StreamEventHandler>([
  ['token', (ev, pacer) => pacer.push(String(ev.data?.delta ?? ''))],
  ['graph_update', (ev, _p, h) => h.onGraphUpdate?.(ev.data as unknown as GraphDelta)],
  // `progress` (a tool call, or step `artifact`) and `artifact`: lib/chatArtifactEvents.ts; `tool`
  // (a row of the tutor's activity trail): lib/tutorActivity.ts; `session` (a chat's start): lib/chatStartEvents.ts
  ...CHAT_ARTIFACT_EVENT_HANDLERS, ...TUTOR_ACTIVITY_EVENT_HANDLERS, ...CHAT_START_EVENT_HANDLERS,
  ['retract', (ev, pacer, h) => {
    // Learning loop (PKG-07): the server withdrew what it streamed (a
    // caught leak). Text still queued in the pacer must never reach the
    // screen after the retract, so it is DROPPED, not flushed.
    pacer.discard();
    h.onRetract?.(String(ev.data?.reason ?? ''));
  }],
  ['phase', (ev, _p, h) => h.onPhase?.(String(ev.data?.phase ?? ''))],
  ['check', (ev, _p, h) => h.onCheck?.(ev.data as unknown as LoopCheckItem)],
  ['hint_offer', (ev, _p, h) => h.onHintOffer?.(Number(ev.data?.rung))],
  ['learner_state', (ev, _p, h) => h.onLearnerState?.(ev.data as unknown as LoopLearnerState)],
  ['budget', (ev, _p, h) => h.onBudget?.(loopBudgetNoticeOf(ev.data))],
  ['error', ev => { throw streamErrorOf(ev); }],
]);

export async function consumeChatStream(
  path: string,
  payload: Record<string, unknown>,
  handlers: StreamChatHandlers,
  /** #866 K10 (the loop routes): Stop pressed after `done` arrived — while the
   *  saved reply is still typing out — resolves with it instead of rejecting:
   *  the server sends `done` only after the turn is saved, so it is the result. */
  { keepDoneOnStop = false }: { keepDoneOnStop?: boolean } = {},
): Promise<ChatResult> {
  const { signal } = handlers;
  const { streamSSE } = await import('@/lib/sse');
  // Tokens go out through the pacer, so a reply the model sends in one burst
  // still types out (lib/streamPacer.ts). It is drained before `done`
  // resolves, because callers swap the streamed bubble for the final message
  // then. Any other exit flushes it first, so a caller's partial-text
  // handling (ADR 0020) sees every token that arrived.
  const pacer = createStreamPacer(delta => handlers.onToken?.(delta));
  let result: ChatResult | null = null;

  try {
    for await (const e of streamSSE<StreamEvent>(
      `${API_URL}${path}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
        signal,
      },
      { idleTimeoutMs: STREAM_IDLE_MS },
    )) {
      const ev = e.data;
      if (ev.type === 'done') result = ev.data as unknown as ChatResult;
      else STREAM_EVENT_HANDLERS.get(ev.type)?.(ev, pacer, handlers);
    }
  } catch (err) {
    pacer.flush();
    throw err;
  }

  if (!result) {
    pacer.flush();
    throw new Error('Chat stream ended without a done event.');
  }
  // Stop pressed while a burst is still being revealed ends the reveal now
  // and rejects like a mid-stream abort, so the caller's Stop path runs.
  const onAbort = () => pacer.flush();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await pacer.drain();
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (!keepDoneOnStop) signal?.throwIfAborted();
  return result;
}
