/**
 * The quiz v2 client (Phase 3 step 1; spec §7, §6.1).
 *
 * Most of these are about the SSE reader, because it is the one piece with
 * real logic: a stream can split a frame anywhere, and a generation that
 * ends without a terminal frame leaves the loading screen spinning forever.
 *
 * The rest are about `client_request_id` and `user_id`, the two values that
 * decide whether a retry costs a student their answer and whether a forged
 * request reaches someone else's quiz.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  answerQuizV2Item,
  fetchQuizV2Setup,
  createQuizV2Session,
  fetchQuizV2ReadyItems,
  followQuizV2Generation,
  newClientRequestId,
  parseFrame,
} from "./api";
import type { QuizV2GenerationFrame } from "./types";

const realFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** An SSE response whose body arrives in the given chunks, so a test can
 *  split a frame exactly where a real network would. */
function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { "Content-Type": "text/event-stream" } });
}

/**
 * One frame on the wire, ending in CRLF — because that is what the server
 * sends.
 *
 * This helper used to write "\n\n", and that single choice hid a bug that
 * broke generation completely: `sse_starlette` ends every frame with
 * "\r\n\r\n", the client looked for "\n\n", and so not one frame was ever
 * found. Every test here passed, and no student could start a quiz. The
 * default is the real bytes now, and `lfFrame` covers the other spelling.
 */
const frame = (f: QuizV2GenerationFrame) => `data: ${JSON.stringify(f)}\r\n\r\n`;

/** The same frame with LF line breaks, which the format also allows. */
const lfFrame = (f: QuizV2GenerationFrame) => `data: ${JSON.stringify(f)}\n\n`;

async function collect(gen: AsyncGenerator<QuizV2GenerationFrame>) {
  const out: QuizV2GenerationFrame[] = [];
  for await (const f of gen) out.push(f);
  return out;
}

beforeEach(() => {
  globalThis.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

describe("the generation stream", () => {
  it("yields each step as it arrives", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([
        frame({ event: "status", step: "read", detail: "42 passages" }),
        frame({ event: "status", step: "concepts", detail: "3 concepts" }),
        frame({ event: "ready", session_id: "qs_1", items: 12, short: false }),
      ]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out.map((f) => f.event)).toEqual(["status", "status", "ready"]);
  });

  it("reads the CRLF frames the server actually writes", async () => {
    // The whole bug in one test. `sse_starlette` ends a frame with
    // "\r\n\r\n"; the client looked for "\n\n" and found nothing, so it
    // buffered a perfect stream to the end, saw no terminal frame, and
    // told the student "We couldn't build that quiz". Every generation
    // failed — in the browser, never in a test, because the test helper
    // wrote LF.
    const body =
      `data: ${JSON.stringify({ event: "status", step: "read", detail: "2 passages" })}\r\n\r\n` +
      `data: ${JSON.stringify({ event: "ready", session_id: "qs_1", items: 5, short: false })}\r\n\r\n`;
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(sseResponse([body]));
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out.map((f) => f.event)).toEqual(["status", "ready"]);
    expect(out[1]).toEqual({ event: "ready", session_id: "qs_1", items: 5, short: false });
  });

  it("reads LF frames too, which the format also allows", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([lfFrame({ event: "ready", session_id: "qs_2", items: 5, short: false })]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toEqual([{ event: "ready", session_id: "qs_2", items: 5, short: false }]);
  });

  it("reads a stream that mixes the two", async () => {
    // Not hypothetical: a proxy can rewrite line breaks on one frame and
    // not the next, and the student loses only the frames it touched.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([
        lfFrame({ event: "status", step: "read", detail: "1 passage" }) +
          frame({ event: "status", step: "write", detail: "5 questions" }) +
          lfFrame({ event: "ready", session_id: "qs_3", items: 5, short: false }),
      ]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out.map((f) => f.event)).toEqual(["status", "status", "ready"]);
  });

  it("survives a CRLF frame cut between the \\r and the \\n", async () => {
    // The nastiest split there is: the separator itself straddles two
    // chunks, so neither half contains a blank line.
    const whole = frame({ event: "ready", session_id: "qs_4", items: 5, short: false });
    const cut = whole.length - 3; // inside "\r\n\r\n"
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([whole.slice(0, cut), whole.slice(cut)]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toEqual([{ event: "ready", session_id: "qs_4", items: 5, short: false }]);
  });

  it("survives a frame split across two chunks", async () => {
    // The failure this guards: parsing on every newline would throw away
    // half a JSON object, and the student would never see that step.
    const whole = frame({ event: "ready", session_id: "qs_1", items: 5, short: false });
    const cut = Math.floor(whole.length / 2);
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([whole.slice(0, cut), whole.slice(cut)]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toEqual([
      { event: "ready", session_id: "qs_1", items: 5, short: false },
    ]);
  });

  it("handles several frames arriving in one chunk", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([
        frame({ event: "status", step: "read", detail: "1 passage" }) +
          frame({ event: "ready", session_id: "qs_1", items: 5, short: true }),
      ]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toHaveLength(2);
  });

  it("skips a line it cannot parse rather than ending the generation", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([
        "data: {not json\n\n",
        ": a keep-alive comment\n\n",
        frame({ event: "ready", session_id: "qs_1", items: 5, short: false }),
      ]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out.map((f) => f.event)).toEqual(["ready"]);
  });

  it("ends in an error when the stream stops without a terminal frame", async () => {
    // The loading screen's only exit is `ready` or `error`. A silent return
    // leaves it spinning forever.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([frame({ event: "status", step: "read", detail: "1 passage" })]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out.at(-1)).toMatchObject({ event: "error", retryable: true });
  });

  it("reports a failed request as an error frame, not a throw", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ detail: "nope" }, 500),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toEqual([
      { event: "error", code: "QUIZ_V2_GENERATION_FAILED", retryable: true },
    ]);
  });

  it("does not offer a retry on a session that is not there", async () => {
    // It will not be there on a second try either.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ detail: "nope" }, 404),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out).toEqual([
      { event: "error", code: "QUIZ_V2_SESSION_NOT_FOUND", retryable: false },
    ]);
  });

  it("reads a question as it becomes ready", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([
        frame({ event: "question_ready", item_id: "qi_1", position: 0, ready: 1, wanted: 5 }),
        frame({ event: "ready", session_id: "qs_1", items: 5, short: false }),
      ]),
    );
    const out = await collect(followQuizV2Generation("u1", "qs_1"));
    expect(out[0]).toEqual({
      event: "question_ready", item_id: "qi_1", position: 0, ready: 1, wanted: 5,
    });
  });

  it("follows the session it was given, with a GET", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([frame({ event: "ready", session_id: "qs_9", items: 5, short: false })]),
    );
    await collect(followQuizV2Generation("u1", "qs_9"));
    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("/api/quiz/v2/sessions/qs_9/events?user_id=u1");
    expect(init.method).toBeUndefined();
  });

  it("goes to the same origin as every other call", async () => {
    // This is the one call that bypasses `fetchJSON`, and it bypasses it
    // only because it must not `res.json()` a stream — not because it gets
    // to pick its own origin. A cross-origin fetch drops the
    // `sapling_session` cookie, so a generation built this way fails for
    // every student while the rest of the screen keeps working.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([frame({ event: "ready", session_id: "qs_1", items: 5, short: false })]),
    );
    await collect(followQuizV2Generation("u1", "qs_1"));
    const [url] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url).startsWith("/api/quiz/v2/sessions")).toBe(true);
  });

  it("sends the session cookie", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      sseResponse([frame({ event: "ready", session_id: "qs_1", items: 5, short: false })]),
    );
    await collect(followQuizV2Generation("u1", "qs_1"));
    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init.credentials).toBe("include");
  });
});

describe("parseFrame", () => {
  it("reads a data line", () => {
    expect(parseFrame('data: {"event":"tip","text":"hi"}')).toEqual({
      event: "tip",
      text: "hi",
    });
  });

  it("ignores a frame with no event", () => {
    expect(parseFrame('data: {"step":"read"}')).toBeNull();
  });

  it("ignores a comment", () => {
    expect(parseFrame(": keep-alive")).toBeNull();
  });
});

describe("the student's id", () => {
  it("rides every request", async () => {
    // `require_self` compares it with the session (§7); a forged value is a
    // 403, never someone else's quiz.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ concepts: [], presets: [], lengths: [] }),
    );
    await fetchQuizV2Setup("user_me");
    const [url] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("user_id=user_me");
  });

  it("sends each concept as its own query value", async () => {
    // Comma-joined, FastAPI would read them as ONE concept named "a,b".
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ concepts: [], presets: [], lengths: [] }),
    );
    await fetchQuizV2Setup("u1", { concepts: ["n1", "n2"] });
    const [url] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("concepts=n1");
    expect(String(url)).toContain("concepts=n2");
  });
});

describe("answer idempotency", () => {
  it("sends the client_request_id it was given", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ outcome: "correct" }),
    );
    await answerQuizV2Item("u1", "qi_1", {
      round: "main",
      attempt: 1,
      answer: { selected: [0] },
      wager: "certain",
      hints_used: 0,
      time_ms: 4000,
      client_request_id: "abc-123",
    });
    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(JSON.parse(init.body).client_request_id).toBe("abc-123");
  });

  it("mints a different id each time it is asked", () => {
    expect(newClientRequestId()).not.toBe(newClientRequestId());
  });

  it("mints an id even without crypto.randomUUID", () => {
    // Older Safari and any non-secure context: `crypto` exists but
    // `randomUUID` does not, so the guard has to check the method rather
    // than the object.
    vi.spyOn(globalThis.crypto, "randomUUID").mockImplementation(() => {
      throw new Error("not available here");
    });
    // The guard is `"randomUUID" in crypto`, so stub the property away
    // instead of letting the call throw.
    const stubbed = { ...globalThis.crypto } as Crypto;
    delete (stubbed as Partial<Crypto>).randomUUID;
    vi.spyOn(globalThis, "crypto", "get").mockReturnValue(stubbed);
    expect(newClientRequestId()).toMatch(/^qr-/);
  });
});

describe("opening a session", () => {
  it("posts the request as JSON and answers with the session's id", async () => {
    // Handoff §10.3: the session exists before any question does, so this
    // is an ordinary request and not a stream.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ session_id: "qs_1", wanted: 12 }),
    );
    const out = await createQuizV2Session("u1", { length: "quick", preset: "learn" });
    expect(out).toEqual({ session_id: "qs_1", wanted: 12 });
    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("/api/quiz/v2/sessions?user_id=u1");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({ length: "quick", preset: "learn" });
  });

  it("asks for the questions written so far", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ items: [{ id: "qi_1", position: 0 }] }),
    );
    const out = await fetchQuizV2ReadyItems("u1", "qs_1");
    expect(out.items).toHaveLength(1);
    const [url] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("/api/quiz/v2/sessions/qs_1/items?user_id=u1");
  });
});
