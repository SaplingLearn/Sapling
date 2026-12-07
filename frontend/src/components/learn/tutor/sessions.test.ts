import { describe, expect, it } from "vitest";
import type { EnrolledCourse } from "@/lib/api";
import { courseColor, kindOf, leavingFor, mergeSessions, sessionTitle, sessionToLeave, shortWhen, sidebarChats, whenGroup } from "./sessions";
import { tutorTopTitle } from "./sessionView";
import { paletteFor } from "@/lib/data";

const now = new Date(2026, 10, 15, 12, 0, 0);
const at = (daysAgo: number) => new Date(2026, 10, 15 - daysAgo, 9, 0, 0).toISOString();

describe("whenGroup / shortWhen", () => {
  it("groups by calendar day, the way the sidebar's recents read", () => {
    expect(whenGroup(at(0), now)).toBe("Today");
    expect(whenGroup(at(1), now)).toBe("Yesterday");
    expect(whenGroup(at(3), now)).toBe("Previous 7 days");
    expect(whenGroup(at(9), now)).toBe("Older");
    expect(whenGroup("not a date", now)).toBe("Older");
    expect(shortWhen(at(0), now)).toBe("today");
    expect(shortWhen(at(1), now)).toBe("yesterday");
  });
});

describe("mergeSessions", () => {
  const recent = [
    { id: "a", topic: "Recursion", mode: "socratic", course_id: "c1", started_at: at(0), ended_at: null, message_count: 3, is_active: true, loop_open: true },
    { id: "b", topic: "Quadratics", mode: "socratic", course_id: "c2", started_at: at(1), ended_at: null, message_count: 2, is_active: true, loop_open: true },
    { id: "c", topic: "Big-O", mode: "socratic", course_id: "c1", started_at: at(2), ended_at: null, message_count: 4, is_active: true, loop_open: false },
  ];

  it("marks a session open from the loop, never from is_active alone", () => {
    const rows = mergeSessions(recent, null, null);
    expect(rows.map((r) => [r.id, r.open])).toEqual([["a", true], ["b", true], ["c", false]]);
  });

  it("the course on screen: its open list is authoritative and lists a session just started", () => {
    const rows = mergeSessions(recent, [{ session_id: "new", topic: "", started_at: at(0), phase: "probe" }], "c1");
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId.new).toMatchObject({ courseId: "c1", open: true });
    expect(byId.a.open).toBe(false); // closed since the recents were read
    expect(byId.b.open).toBe(true); // another course: left as listed
    expect(rows[rows.length - 1].id).toBe("c"); // newest first
  });
});

describe("mergeSessions — a capped open list (#866 K29)", () => {
  const row = (id: string, daysAgo: number, loopOpen: boolean) => (
    { id, topic: id, mode: "socratic", course_id: "c1", started_at: at(daysAgo), ended_at: null, message_count: 1, is_active: true, loop_open: loopOpen }
  );
  const listedOpen = (id: string, daysAgo: number) => ({ session_id: id, topic: id, started_at: at(daysAgo), phase: "teach" as const });

  it("an open session older than an incomplete list's oldest stays open", () => {
    const rows = mergeSessions([row("new", 0, true), row("old", 9, true)], [listedOpen("new", 0)], "c1", false);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.open]))).toEqual({ new: true, old: true });
  });

  it("an unlisted session newer than the list's oldest was wrapped up since the recents were read", () => {
    const rows = mergeSessions([row("mid", 2, true), row("new", 0, true)], [listedOpen("new", 0), listedOpen("older", 5)], "c1", false);
    expect(rows.find((r) => r.id === "mid")?.open).toBe(false);
  });

  it("a complete list decides every row of its course", () => {
    const rows = mergeSessions([row("old", 9, true)], [listedOpen("new", 0)], "c1", true);
    expect(rows.find((r) => r.id === "old")?.open).toBe(false);
  });
});

describe("tutorTopTitle (PR #866 review: one header per page)", () => {
  const course = { course_id: "c1", course_code: "CS101", course_name: "Introduction to Computer Science" } as EnrolledCourse;
  it("a course page names the course; New chat is the home's", () => {
    expect(tutorTopTitle("course", course, null, null)).toBe("CS101 · Introduction to Computer Science");
    expect(tutorTopTitle("home", course, null, null)).toBe("New chat");
  });
  it("a session is its row's name, never \"Just ask\" or \"Guided session\"", () => {
    const row = { id: "s1", topic: "", courseId: "c1", startedAt: at(0), open: true };
    expect(tutorTopTitle("session", course, null, { ...row, kind: "chat" })).toBe("Chat");
    expect(tutorTopTitle("session", course, null, { ...row, kind: "session" })).toBe("Session");
    expect(tutorTopTitle("session", course, null, { ...row, topic: "Recursion" })).toBe("Recursion");
    expect(tutorTopTitle("session", course, { topic: "Big-O" }, null)).toBe("Big-O");
  });
});

describe("session kinds (Tutor hierarchy)", () => {
  it("a row's own kind, else plan when it has a plan, else unknown", () => {
    expect(kindOf({ kind: "chat" })).toBe("chat");
    expect(kindOf({ kind: "session", plan_id: "p1" })).toBe("session");
    expect(kindOf({ plan_id: "p1" })).toBe("plan");
    expect(kindOf({ kind: "bogus" as never })).toBeNull();
    expect(kindOf({})).toBeNull();
  });

  it("mergeSessions carries the kind from the recents and the open list", () => {
    const rows = mergeSessions(
      [{ id: "a", topic: "A", mode: "socratic", course_id: "c1", started_at: at(0), ended_at: null, message_count: 1, is_active: true, loop_open: true, kind: "chat" },
        { id: "p", topic: "P", mode: "socratic", course_id: "c2", started_at: at(1), ended_at: null, message_count: 1, is_active: true, loop_open: true, plan_id: "plan-1" }],
      [{ session_id: "a", topic: "A", started_at: at(0), phase: "teach" }, { session_id: "n", topic: "", started_at: at(0), phase: "probe", kind: "plan" }],
      "c1",
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.kind]));
    expect(byId).toEqual({ a: "chat", p: "plan", n: "plan" });
  });

  it("a nameless session is named by its kind", () => {
    expect(sessionTitle({ topic: "", kind: "chat" })).toBe("Chat");
    expect(sessionTitle({ topic: "", kind: "plan" })).toBe("Session");
  });
});

describe("sessionToLeave: a start wraps up only a plan-less loop session", () => {
  const open = [
    { session_id: "chat", topic: "", started_at: at(0), phase: "teach" as const, kind: "chat" as const },
    { session_id: "plan", topic: "", started_at: at(0), phase: "teach" as const, plan_id: "p1" },
    { session_id: "loop", topic: "", started_at: at(1), phase: "teach" as const },
  ];
  it("the session on screen: only when it is an open session-kind one", () => {
    expect(sessionToLeave({ id: "s", open: true, kind: "session" }, open)).toBe("s");
    expect(sessionToLeave({ id: "s", open: true, kind: "chat" }, open)).toBeNull();
    expect(sessionToLeave({ id: "s", open: true, kind: "plan" }, open)).toBeNull();
    expect(sessionToLeave({ id: "s", open: false, kind: "session" }, open)).toBeNull();
  });
  it("nothing on screen: the course's open session-kind one, never a chat or a plan's", () => {
    expect(sessionToLeave(null, open)).toBe("loop");
    expect(sessionToLeave(null, open.slice(0, 2))).toBeNull();
    expect(sessionToLeave(null, null)).toBeNull();
  });
});

describe("leavingFor / sidebarChats", () => {
  it("a chat start leaves nothing; another wraps up what sessionToLeave names, only when asked", () => {
    const onScreen = { id: "s", open: true, kind: "session" as const };
    expect(leavingFor(true, "chat", onScreen, null)).toBeNull();
    expect(leavingFor(false, "session", onScreen, null)).toBeNull();
    expect(leavingFor(true, "session", onScreen, null)).toBe("s");
    expect(leavingFor(true, "session", { ...onScreen, id: null }, [{ session_id: "o", topic: "", started_at: at(0), phase: "teach" }])).toBe("o");
  });

  it("the sidebar's chats are every session no plan runs, named and dated", () => {
    const course = { course_id: "c1", course_code: "CS101", course_name: "Intro" } as EnrolledCourse;
    const row = { topic: "", courseId: "c1", startedAt: at(0), open: true };
    const chats = sidebarChats([{ ...row, id: "a", kind: "chat" }, { ...row, id: "p", kind: "plan" }, { ...row, id: "s", topic: "Intro", kind: "session" }], [course]);
    expect(chats.map((c) => [c.id, c.title, c.when])).toEqual([["a", "Chat", at(0)], ["s", "Session", at(0)]]);
  });
});

describe("courseColor", () => {
  it("is the course's own colour, else the one the dashboard and graph give its id", () => {
    const c = { course_id: "c-112", course_code: "CS 112", course_name: "Data Structures" } as EnrolledCourse;
    expect(courseColor({ ...c, color: "#123456" })).toBe("#123456");
    expect(courseColor(c)).toBe(paletteFor("c-112"));
    expect(courseColor(undefined)).toBe(paletteFor(null));
  });
});
