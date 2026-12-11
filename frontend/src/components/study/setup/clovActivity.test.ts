// @vitest-environment jsdom
/**
 * Ask Clov's status line (setup/clovActivity.ts): a plan's sessions counted per
 * exam (a plan records its exam), chats per course (a chat records none).
 */
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const plansApi = vi.hoisted(() => ({ listPlans: vi.fn() }));
vi.mock("@/lib/plans/api", () => plansApi);
const tutorApi = vi.hoisted(() => ({ getSessions: vi.fn() }));
vi.mock("@/lib/api/tutor", async (orig) => ({ ...(await orig<object>()), ...tutorApi }));

import type { Session } from "@/lib/api/tutor";
import { CS112, finishedPlan, midtermPlan } from "@/lib/plans/__fixtures__/plans";
import { clearReadCache } from "@/lib/readCache";
import { clovActivityOf, clovStatusLine, useClovActivity } from "./clovActivity";

const chat = (id: string, startedAt: string, over: Partial<Session> = {}): Session => ({
  id, topic: `Chat ${id}`, mode: "socratic", course_id: CS112, started_at: startedAt, ended_at: null,
  message_count: 2, is_active: true, kind: "chat", ...over,
});
const SESSIONS = [
  chat("c1", "2025-12-01T10:00:00Z"),
  chat("c2", "2025-12-04T10:00:00Z"),
  chat("p1", "2025-12-03T10:00:00Z", { kind: "plan", plan_id: "plan-midterm1" }),
  chat("other", "2025-12-05T10:00:00Z", { course_id: "course-ma242" }),
];
const PLANS = [midtermPlan(), finishedPlan(), midtermPlan({ id: "plan-other", course_id: "course-ma242" })];
const MID1 = { id: "exam-mid1", title: "Midterm 1" };
const at = (examId: string | null, sessions = SESSIONS, limit?: number) =>
  clovActivityOf({ plans: PLANS, sessions, courseId: CS112, examId, limit });

describe("clovActivityOf", () => {
  it("counts the exam's plans and the sessions they have started; the course's chats", () => {
    const a = at("exam-mid1");
    expect([a.plansForExam, a.sessionsForExam, a.plansInCourse]).toEqual([1, 2, 2]);
    expect(a.activePlan?.id).toBe("plan-midterm1");
    expect([a.chats, a.chatsMore]).toEqual([2, false]);
    expect(a.lastChat).toEqual({ id: "c2", topic: "Chat c2", startedAt: "2025-12-04T10:00:00Z", href: "/learn?resume=c2" });
  });

  it("no exam: nothing counted per exam", () => {
    expect([at(null).plansForExam, at(null).sessionsForExam]).toEqual([0, 0]);
  });

  it("a read that stopped at its limit may hold more chats", () => {
    expect(at(null, SESSIONS, 4).chatsMore).toBe(true);
  });
});

describe("clovStatusLine", () => {
  const ctx = { exam: MID1, courseLabel: "CS 112" };
  it("plan: the exam's sessions, else its plan, else none yet", () => {
    expect(clovStatusLine(at("exam-mid1"), { mode: "plan" }, ctx)).toBe("2 Clov sessions on Midterm 1");
    const noRuns = clovActivityOf({ plans: [midtermPlan({ sessions: [] })], sessions: [], courseId: CS112, examId: "exam-mid1" });
    expect(clovStatusLine(noRuns, { mode: "plan" }, ctx)).toBe("Plan made for Midterm 1");
    expect(clovStatusLine(at("exam-x"), { mode: "plan" }, { ...ctx, exam: { id: "exam-x", title: "Final" } })).toBe("No plan for Final yet");
  });

  it("plan with no exam: the active plan, else the course's plans", () => {
    expect(clovStatusLine(at(null), { mode: "plan" }, { ...ctx, exam: null })).toBe("Plan for Midterm 1 under way");
    const ended = clovActivityOf({ plans: [finishedPlan()], sessions: [], courseId: CS112, examId: null });
    expect(clovStatusLine(ended, { mode: "plan" }, { ...ctx, exam: null })).toBe("1 plan in CS 112");
  });

  it("chat: the course's chats, never an exam's", () => {
    expect(clovStatusLine(at("exam-mid1"), { mode: "chat" }, ctx)).toBe("2 chats in CS 112");
    expect(clovStatusLine(at(null, SESSIONS, 4), { mode: "chat" }, ctx)).toBe("2+ chats in CS 112");
    expect(clovStatusLine(at(null, []), { mode: "chat" }, ctx)).toBe("No chats in CS 112 yet");
  });

  it("says nothing while the reads are not in", () => {
    expect(clovStatusLine(null, { mode: "chat" }, ctx)).toBeNull();
  });
});

describe("useClovActivity", () => {
  beforeEach(() => {
    clearReadCache();
    plansApi.listPlans.mockReset().mockResolvedValue(PLANS);
    tutorApi.getSessions.mockReset().mockResolvedValue({ sessions: SESSIONS });
  });

  it("reads the course's plans and the student's sessions", async () => {
    const { result } = renderHook(() => useClovActivity({ userId: "u1", courseId: CS112, exam: MID1 }));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.sessionsForExam).toBe(2);
    expect(plansApi.listPlans).toHaveBeenCalledWith("u1", CS112);
    expect(tutorApi.getSessions).toHaveBeenCalledWith("u1", 50);
  });

  it("reads nothing when the Tutor is hidden", () => {
    const { result } = renderHook(() => useClovActivity({ userId: "u1", courseId: CS112, exam: MID1 }, false));
    expect(result.current).toBeNull();
    expect(plansApi.listPlans).not.toHaveBeenCalled();
    expect(tutorApi.getSessions).not.toHaveBeenCalled();
  });
});
