// @vitest-environment jsdom
/**
 * The ratchet over lib/readCacheRules.ts: every exported function of the api
 * clients is called against a stubbed fetch, and every write it sends must
 * match a rule. A write no rule names would drop the whole cache (correct,
 * just slow): a new endpoint gets its rule, or lands here as a failure.
 *
 * A function the probe cannot drive to the network is pinned in UNPROBED by
 * name, so a new one cannot slip past unexamined.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as api from "@/lib/api";
import * as artifactsApi from "@/components/learn/chat/artifacts/api";
import * as flashcardSetsApi from "@/lib/flashcardSetsApi";
import * as libraryApi from "@/lib/libraryApi";
import * as loopExam from "@/lib/loopExam";
import * as plansApi from "@/lib/plans/api";
import * as notesApi from "@/lib/notesApi";
import * as quizApi from "@/lib/quiz/api";
import * as quizV2Api from "@/lib/quizV2/api";
import * as studyApi from "@/lib/studyApi";
import * as studyGuideApi from "@/lib/studyGuide/api";
import * as topicChecklistApi from "@/lib/topicChecklistApi";
import { ruleFor, WRITE_RULES } from "./readCacheRules";

const CLIENTS: Record<string, Record<string, unknown>> = {
  api, artifactsApi, flashcardSetsApi, libraryApi, loopExam, notesApi, plansApi, quizApi, quizV2Api, studyApi, studyGuideApi,
  topicChecklistApi,
};

/** Plumbing every client calls with its own path; not an endpoint itself. */
const PLUMBING = new Set(["fetchJSON", "consumeChatStream", "onSessionExpired", "shouldFallBackToJson"]);

/** Functions the probe cannot drive to fetch, and why. */
const UNPROBED: Record<string, string> = {
  "api.aiLimitOf": "reads an ApiError; no request",
  "api.budgetPauseOf": "reads an ApiError; no request",
  "api.calendarAuthUrl": "builds a URL the browser navigates to",
  "api.documentOriginalUrl": "builds a URL the browser opens (View original)",
  "api.documentThumbnailUrl": "builds an image URL (GET)",
  "api.isGradescopeSyncPending": "reads a sync answer; no request",
  "api.loopPauseOf": "reads an ApiError; no request",
  "api.newTurnId": "mints an id; no request",
  "quizV2Api.followQuizV2Generation": "a GET event stream (raw fetch); writes nothing",
  "quizV2Api.newClientRequestId": "mints an id; no request",
  "quizV2Api.parseFrame": "parses an SSE frame; no request",
};

// One argument that is every shape at once: a string to a template, an
// object to a spread, a callable, an empty iterable. It is never a thenable.
const anything: unknown = new Proxy(function anything() {}, {
  get(_target, prop) {
    if (prop === Symbol.toPrimitive || prop === "toJSON" || prop === "toString") return () => "x";
    if (prop === "then" || prop === Symbol.asyncIterator) return undefined;
    if (prop === Symbol.iterator) return function* empty() {};
    if (prop === "length") return 0;
    return anything;
  },
  apply: () => anything,
  construct: () => anything as object,
  has: () => false,
});

const ARG_SETS: unknown[][] = [
  Array(8).fill(anything),
  Array(8).fill("x"),
  [new FormData(), "x", "x", "x"],
  ["x", new File(["x"], "x.png", { type: "image/png" }), "x", "x"],
  [new File(["x"], "x.png", { type: "image/png" }), "x", "x", "x"],
];

type Call = { method: string; url: string };

async function probe(fn: (...args: unknown[]) => unknown, calls: Call[]): Promise<boolean> {
  for (const args of ARG_SETS) {
    const before = calls.length;
    try {
      await Promise.race([Promise.resolve(fn(...args)), new Promise((r) => setTimeout(r, 50))]);
    } catch {
      /* a fake answer the function did not like: the call already went out */
    }
    if (calls.length > before) return true;
  }
  return false;
}

describe("read-cache write rules", () => {
  const calls: Call[] = [];
  const unreached: string[] = [];

  beforeAll(async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ method: (init?.method ?? "GET").toUpperCase(), url: String(input) });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    });
    for (const [client, exports] of Object.entries(CLIENTS)) {
      for (const [name, value] of Object.entries(exports)) {
        if (typeof value !== "function" || PLUMBING.has(name) || /^class\b/.test(String(value))) continue;
        if (/^[A-Z]/.test(name)) continue; // classes and constructors
        if (!(await probe(value as (...a: unknown[]) => unknown, calls))) unreached.push(`${client}.${name}`);
      }
    }
  }, 60_000);

  afterAll(() => vi.unstubAllGlobals());

  it("every write the clients send has a rule", () => {
    const writes = calls.filter((c) => c.method !== "GET");
    expect(writes.length).toBeGreaterThan(100);
    const orphans = [...new Set(writes.filter((c) => !ruleFor(c.method, c.url)).map((c) => `${c.method} ${c.url}`))];
    expect(orphans).toEqual([]);
  });

  it("every function reached the network, or is pinned in UNPROBED", () => {
    expect(unreached.sort()).toEqual(Object.keys(UNPROBED).sort());
  });

  it("every rule is used by some write", () => {
    const writes = calls.filter((c) => c.method !== "GET");
    const used = new Set(writes.map((c) => ruleFor(c.method, c.url)));
    const unused = WRITE_RULES.filter((r) => !used.has(r)).map((r) => r.write.source);
    expect(unused).toEqual([]);
  });
});
