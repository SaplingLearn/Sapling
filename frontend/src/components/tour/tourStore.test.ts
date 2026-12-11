// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { clearPending, forgetTours, freshPending, tourKey, markWelcomeSeen, parseTourMemory, PENDING_TTL_MS, queueTour, queueWelcome, queuedHere } from "./tourStore";
import { USER_SCOPED_LOCAL_PREFIXES } from "@/lib/userScopedStorage";

const read = () => parseTourMemory(window.localStorage.getItem(tourKey("u1")));

beforeEach(() => window.localStorage.clear());

describe("parseTourMemory", () => {
  it("reads nothing from nothing, or from junk", () => {
    expect(parseTourMemory(null)).toEqual({ welcomeSeen: false, pending: null });
    expect(parseTourMemory("{")).toEqual({ welcomeSeen: false, pending: null });
    expect(parseTourMemory(JSON.stringify({ pending: { id: "nope", at: 1 } }))).toEqual({ welcomeSeen: false, pending: null });
    // A tour that no longer exists, queued before it went.
    expect(parseTourMemory(JSON.stringify({ pending: { id: "quiz", at: 1 } }))).toEqual({ welcomeSeen: false, pending: null });
  });
});

describe("freshPending", () => {
  it("keeps a queued tour for PENDING_TTL_MS, then drops it", () => {
    const m = { welcomeSeen: false, pending: { id: "file" as const, at: 1000 } };
    expect(freshPending(m, 1000 + PENDING_TTL_MS)).toBe("file");
    expect(freshPending(m, 1001 + PENDING_TTL_MS)).toBeNull();
  });
});

describe("queueing", () => {
  it("queues a page's tour and clears it", () => {
    queueTour("u1", "study", 5);
    expect(read().pending).toMatchObject({ id: "study", at: 5 });
    // The tab that asked is the one that runs it.
    expect(queuedHere(read().pending)).toBe(true);
    expect(queuedHere({ id: "study", at: 5, tab: "another-tab" })).toBe(false);
    expect(queuedHere({ id: "study", at: 5 })).toBe(true);
    clearPending("u1");
    expect(read().pending).toBeNull();
  });

  it("queues the dashboard's pointer, not its whole welcome, once per device", () => {
    queueWelcome("u1", 10);
    expect(read().pending?.id).toBe("start");
    clearPending("u1");
    markWelcomeSeen("u1");
    queueWelcome("u1", 20);
    expect(read().pending).toBeNull();
  });

  it("forgets everything, so the pointer is queued again", () => {
    markWelcomeSeen("u1");
    queueTour("u1", "file", 10);
    forgetTours("u1");
    expect(read()).toEqual({ welcomeSeen: false, pending: null });
    queueWelcome("u1", 20);
    expect(read().pending?.id).toBe("start");
  });

  it("never queues the pointer over a page's tour waiting to start", () => {
    queueTour("u1", "file", 10);
    queueWelcome("u1", 11);
    expect(read().pending?.id).toBe("file");
  });

  it("is per student, and cleared at sign-out", () => {
    queueTour("u1", "file");
    expect(window.localStorage.getItem(tourKey("u2"))).toBeNull();
    expect(USER_SCOPED_LOCAL_PREFIXES.some(p => tourKey("u1").startsWith(p))).toBe(true);
  });
});
