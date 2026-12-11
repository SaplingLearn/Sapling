// @vitest-environment jsdom
/**
 * Ask Clov on the Study hub (setup/clov.ts): no dialog, every action a link
 * onto the Tutor's own pages, hidden with the Tutor.
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { linkStart } from "@/components/learn/tutor/startRoutes";
import { readDeepLink } from "@/components/learn/deepLink";
import { clovChatHref, clovPlanHref, clovSetup, clovShown, clovStartHref } from "./clov";
import type { ToolContext } from "./types";

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  userId: "u1", courseId: "cs101", courseLabel: "CS101",
  exam: { id: "mid1", title: "Midterm Exam 1" }, scopeConceptIds: ["n1"],
  returnTo: "/study?course=cs101&exam=mid1", onNavigate: vi.fn(), ...over,
});
const link = (href: string) => readDeepLink(new URL(href, "https://x.test").searchParams);

describe("clovPlanHref: New plan, prefilled", () => {
  it("picks the exam (the calendar's Prepare link)", () => {
    const d = link(clovPlanHref({ courseId: "cs101", examId: "mid1" }));
    expect([d.course, d.milestone, d.view]).toEqual(["cs101", "mid1", ""]);
    expect(linkStart(d)).toBeNull();
  });

  it("with a concept, picks it as My own pick (every Learn link's route), exam or not", () => {
    const d = link(clovPlanHref({ courseId: "cs101", examId: "mid1", conceptId: "n1", conceptName: "Recursion" }));
    expect(d.course).toBe("cs101");
    expect(d.milestone).toBe("");
    expect(linkStart(d)).toEqual({ to: "plan", pick: { concept: "n1" } });
  });

  it("with neither, opens New plan for the course with nothing picked", () => {
    const d = link(clovPlanHref({ courseId: "cs101", examId: null }));
    expect([d.course, d.view, d.milestone]).toEqual(["cs101", "new-plan", ""]);
  });
});

describe("clovSetup", () => {
  it("has no dialog: a plan's More options opens New plan for the exam; a chat has none", () => {
    expect(clovSetup.Dialog).toBeNull();
    expect(clovSetup.changeHref?.(ctx(), { mode: "plan" })).toBe(clovPlanHref({ courseId: "cs101", examId: "mid1" }));
    expect(clovSetup.changeHref?.(ctx({ exam: null }), { mode: "plan" })).toBe(clovPlanHref({ courseId: "cs101" }));
    expect(clovSetup.changeHref?.(ctx(), { mode: "chat" })).toBeNull();
  });

  it("defaults to a plan for the selected exam, a chat for the whole course", () => {
    expect(clovSetup.defaults(ctx())).toEqual({ mode: "plan" });
    expect(clovSetup.defaults(ctx({ exam: null }))).toEqual({ mode: "chat" });
  });

  it("keeps a saved mode and drops anything else", () => {
    expect(clovSetup.normalize({ mode: "chat" }, ctx())).toEqual({ mode: "chat" });
    expect(clovSetup.normalize({ mode: "voice" }, ctx())).toBeNull();
    expect(clovSetup.normalize("plan", ctx())).toBeNull();
    expect(clovSetup.normalize(null, ctx())).toBeNull();
  });

  it("the bar: plan or chat, then what it is for; a chat names only the course", () => {
    const plan = clovSetup.rows({ mode: "plan" }, ctx());
    expect(plan.first.kind === "choice" && plan.first.choices?.map((c) => c.label)).toEqual(["New plan", "New chat"]);
    expect(plan.first.kind === "choice" && plan.first.value).toBe("plan");
    expect(plan.first.kind === "choice" && plan.first.pick({ mode: "plan" }, "chat")).toEqual({ mode: "chat" });
    expect(plan.second[0].kind === "note" && plan.second[0].note).toBe("Midterm Exam 1");
    const chat = clovSetup.rows({ mode: "chat" }, ctx()).second[0];
    expect(chat.kind === "note" && chat.note).toBe("CS101: a chat is for the whole course");
    expect(clovSetup.summary({ mode: "plan" }, ctx())).toBe("A plan for Midterm Exam 1, in the Tutor");
    expect(clovSetup.summary({ mode: "plan" }, ctx({ exam: null }))).toBe("A plan for CS101, in the Tutor");
    expect(clovSetup.summary({ mode: "chat" }, ctx())).toBe("Opens CS101 in the Tutor");
  });

  it("Start's label follows the mode", () => {
    expect(clovSetup.startLabel({ mode: "plan" }, ctx())).toBe("Start plan");
    expect(clovSetup.startLabel({ mode: "chat" }, ctx())).toBe("Start chat");
  });

  it("Start navigates through the hub: New plan for a plan, the course page for a chat", () => {
    const c = ctx();
    const plan = renderHook(() => clovSetup.useStart({ mode: "plan" }, c)).result.current;
    expect([plan.busy, plan.error]).toEqual([false, null]);
    plan.start();
    expect(c.onNavigate).toHaveBeenLastCalledWith(clovPlanHref({ courseId: "cs101", examId: "mid1" }));
    renderHook(() => clovSetup.useStart({ mode: "chat" }, c)).result.current.start();
    expect(c.onNavigate).toHaveBeenLastCalledWith("/learn?course=cs101&view=course");
    expect(clovStartHref({ mode: "chat" }, c)).toBe(clovChatHref("cs101"));
  });
});

describe("clovShown", () => {
  it("hides Ask Clov with the Tutor, and while the flags load", () => {
    expect(clovShown({})).toBe(true);
    expect(clovShown({ hide_tutor: "off" })).toBe(true);
    expect(clovShown({ hide_tutor: "on" })).toBe(false);
    expect(clovShown({}, false)).toBe(false);
  });
});
