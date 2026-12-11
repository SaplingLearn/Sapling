import { describe, expect, it } from "vitest";
import type { QuizV2Resumable } from "@/lib/quizV2/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import { cardsItem, chatItem, chatStartItem, guideItem, guideNewItem, guideOpenItem, lastQuizItem, pickUpItems, quizResumeItem, quizStartItem, scoreBar } from "./pickUpModel";

const TODAY = new Date(2026, 10, 8, 12);
const RETURN = "/study?course=c1&exam=e2";

const found = (over: Partial<QuizV2Resumable> = {}): QuizV2Resumable => ({
  session: { id: "s1", title: null } as QuizV2Resumable["session"],
  progress: { answered: 6, total: 10 },
  concepts: [{ concept_id: "a", name: "Functions" }] as QuizV2Resumable["concepts"],
  ...over,
});
const guide = (read: number, over: Partial<GuideCard> = {}): GuideCard => ({
  id: "g1", title: "Midterm 1 guide", status: "ready",
  bars: [0, 1, 2].map(i => ({ title: `S${i}`, tier: "learning", weight: 1, read: i < read })),
  ...over,
} as GuideCard);
const chat = (id: string, topic: string, at: Date) => ({ id, topic, startedAt: at.toISOString(), href: `/learn?resume=${id}` });

describe("Pick up where you left off", () => {
  it("resumes the unfinished quiz where it was left, coming back to the hub", () => {
    const item = quizResumeItem(found(), "c1", RETURN)!;
    expect(item).toMatchObject({ kind: "quiz", title: "Functions quiz", label: "Resume: Functions quiz", sub: "6 of 10 answered", progress: { done: 6, total: 10 }, testId: "quiz-v2-resume" });
    const url = new URL(item.href, "http://x");
    expect(url.pathname).toBe("/quiz/session/s1");
    expect(Object.fromEntries(url.searchParams)).toEqual({ from: "link", return: RETURN, course: "c1" });
    // Its own title wins; nothing to resume is no card.
    expect(quizResumeItem(found({ session: { id: "s1", title: "Practice run" } as QuizV2Resumable["session"] }), "c1", RETURN)!.title).toBe("Practice run");
    expect(quizResumeItem(found({ session: null }), "c1", RETURN)).toBeNull();
    expect(quizResumeItem(found({ progress: { answered: 0, total: 0 } }), "c1", RETURN)).toBeNull();
    expect(quizResumeItem(null, "c1", RETURN)).toBeNull();
  });

  it("else the last quiz's summary, when it has one", () => {
    expect(lastQuizItem({ at: 1, when: "Nov 2", name: "Loops", score: 50, delta: null, href: "/quiz/session/q9" }))
      .toMatchObject({ kind: "quiz", title: "Loops", sub: "Scored 50% · Nov 2", href: "/quiz/session/q9", progress: { done: 5, total: 10 } });
    expect(lastQuizItem({ at: 1, when: "", name: "Loops", score: 50, delta: null })).toBeNull();
    expect(lastQuizItem(null)).toBeNull();
  });

  it("a guide part read, at the next section", () => {
    expect(guideItem(guide(1))).toMatchObject({ kind: "guide", title: "Midterm 1 guide", sub: "Section 2 of 3", progress: { done: 1, total: 3 }, href: "/study/guide/g1?at=next" });
    // Not begun, read through, or not finished being written: nothing to pick up.
    expect(guideItem(guide(0))).toBeNull();
    expect(guideItem(guide(3))).toBeNull();
    expect(guideItem(guide(1, { status: "generating" }))).toBeNull();
    expect(guideItem(null)).toBeNull();
  });

  it("the course's newest Clov chat, opened in the Tutor", () => {
    const item = chatItem(chat("t2", "Why does my slice skip the last item?", new Date(2026, 10, 7, 9)), TODAY)!;
    expect(item).toMatchObject({ kind: "chat", title: "Why does my slice skip the last item?", sub: "Clov chat, yesterday", href: "/learn?resume=t2", progress: null });
    expect(chatItem(chat("t3", "  ", new Date(2026, 10, 1, 9)), TODAY)!.title).toBe("Clov chat");
    expect(chatItem(null, TODAY)).toBeNull();
  });

  it("is quiz, guide, chat; a hidden tool's place goes to the flashcards", () => {
    const g = guideItem(guide(1));
    const c = cardsItem("CS101", "No cards yet", "/flashcards");
    expect(pickUpItems({ quiz: null, guide: g, chat: null })).toEqual([g]);
    expect(pickUpItems({ quiz: null, guide: g, chat: null, cards: c })).toEqual([g, c]);
    expect(pickUpItems({ quiz: null, guide: null, chat: null })).toEqual([]);
    const q = quizStartItem("CS101", "5 concepts, no quiz yet", "/quiz?start=1");
    const ch = chatStartItem(null, "/learn");
    expect(pickUpItems({ quiz: q, guide: g, chat: ch, cards: c })).toEqual([q, g, ch]);
  });

  it("with nothing open, starts something in each tool", () => {
    expect(quizStartItem("Midterm Exam", "Last score 60%", "/quiz?x")).toMatchObject({
      kind: "quiz", title: "Midterm Exam quiz", label: "Start: Midterm Exam quiz", sub: "Last score 60%", href: "/quiz?x", progress: null,
    });
    expect(quizStartItem("CS101", "Last score 60%", "/quiz", 60).progress).toEqual({ done: 6, total: 10 });
    expect(scoreBar(null)).toBeNull();
    expect(scoreBar(104)).toEqual({ done: 10, total: 10 });
    expect(guideNewItem({ title: "Midterm Exam" }, "/study/guide?x")).toMatchObject({ kind: "guide", title: "Guide for Midterm Exam", label: "New: Guide for Midterm Exam" });
    expect(guideNewItem(null, "/study/guide").title).toBe("New study guide");
    expect(chatStartItem({ name: "Recursion" }, "/learn?x")).toMatchObject({ kind: "chat", title: "Ask Clov about Recursion", sub: "New chat", href: "/learn?x" });
    expect(chatStartItem(null, "/learn").title).toBe("Ask Clov");
    expect(cardsItem("CS101", "5 to review · 24 cards", "/flashcards?x")).toMatchObject({ kind: "cards", title: "CS101 flashcards", sub: "5 to review · 24 cards" });
  });

  it("opens a guide that is not part read: start, read again, or one still being written", () => {
    expect(guideOpenItem(guide(0), "3 sections, not started")).toMatchObject({ label: "Start: Midterm 1 guide", sub: "3 sections, not started", progress: { done: 0, total: 3 } });
    expect(guideOpenItem(guide(3), "Read through")!.label).toBe("Read again: Midterm 1 guide");
    expect(guideOpenItem({ ...guide(0), status: "generating" }, "Being written")).toMatchObject({ label: "Open: Midterm 1 guide", progress: null });
    expect(guideOpenItem(null, "No guides yet")).toBeNull();
    // Opened at the top, except a part-read one (still being written) at the next section.
    expect(guideOpenItem(guide(0), "x")!.href).toBe("/study/guide/g1");
    expect(guideOpenItem({ ...guide(1), status: "generating" }, "x")!.href).toBe("/study/guide/g1?at=next");
  });
});
