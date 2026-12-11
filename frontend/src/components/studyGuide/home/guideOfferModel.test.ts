/**
 * The Study guides page's green block, as rules: which exam it offers a guide
 * for, the concepts the guide would start with, and the words it says.
 */
import { describe, expect, it } from "vitest";

import type { Assessment, Concept, Status } from "../../study/studyModel";
import { guideOffer, hasGuideFor, restText, weakestFirst } from "./guideOfferModel";
import { offerCopy } from "./GuidesNext";
import { guide } from "./testKit";

const TODAY = new Date(2026, 10, 12, 12);

const concept = (id: string, st: Status, m: number): Concept => ({
  id, name: id, st, m, lastStudied: null, pre: [], post: [], step: 0, group: "", gap: "", weekDelta: 0,
});
const dated = (id: string, title: string, iso: string, type: Assessment["type"] = "Exam"): Assessment =>
  ({ id, title, iso, type, rawType: type.toLowerCase() });

const TOPICS = [
  concept("var", "mastered", 96),
  concept("loop", "progress", 60),
  concept("rec", "review", 30),
  concept("arr", "new", 0),
  concept("tree", "new", 0),
  concept("hash", "mastered", 81),
];
const LIST = [
  dated("past", "Midterm 1", "2026-10-01"),
  dated("q", "Quiz 3", "2026-11-13", "Quiz"),
  dated("e1", "Midterm 2", "2026-11-21"),
  dated("e2", "Final Exam", "2026-12-15"),
];

describe("hasGuideFor", () => {
  it("is a guide of the course for an exam or assignment labelled with the exam's title", () => {
    const g = guide({ course_id: "c1", scope_kind: "exam", scope_label: " midterm 2 " });
    expect(hasGuideFor([g], "c1", { id: "e1", title: "Midterm 2" })).toBe(true);
    expect(hasGuideFor([g], "c2", { id: "e1", title: "Midterm 2" })).toBe(false);
    expect(hasGuideFor([{ ...g, scope_kind: "course" }], "c1", { id: "e1", title: "Midterm 2" })).toBe(false);
  });

  it("goes by the guide's scope_id when the list sends it, whatever the label says", () => {
    const g = guide({ course_id: "c1", scope_kind: "exam", scope_id: "e1", scope_label: "Midterm 2" });
    expect(hasGuideFor([g], "c1", { id: "e1", title: "Renamed exam" })).toBe(true);
    expect(hasGuideFor([g], "c1", { id: "e2", title: "Midterm 2" })).toBe(false);
  });
});

describe("weakestFirst", () => {
  it("is the study queue, then the mastered concepts, lowest first", () => {
    expect(weakestFirst(TOPICS).map(t => t.id)).toEqual(["rec", "loop", "arr", "tree", "hash", "var"]);
  });
});

describe("guideOffer", () => {
  const offer = (guides = [guide({ course_id: "c1", scope_label: "Midterm 2" })], links = {}) =>
    guideOffer({ list: LIST, guides, courseId: "c1", topics: TOPICS, links, today: TODAY });

  it("is for the soonest exam ahead with no guide: never a past one, a quiz, or one with a guide", () => {
    expect(offer().exam?.id).toBe("e2");
    expect(offer([]).exam?.id).toBe("e1");
    expect(offer().examsAhead).toBe(2);
  });

  it("starts with the exam's own concepts when the outline links any, else the course's", () => {
    expect(offer(undefined, { e2: ["var", "rec"] }).start.map(t => t.id)).toEqual(["rec", "var"]);
    const course = offer(undefined, { e2: ["gone"] });
    expect(course.start.map(t => t.id)).toEqual(["rec", "loop", "arr"]);
    expect(course.rest).toBe(3);
    expect(course.restNotStarted).toBe(1);
  });

  it("is for the whole course once every exam ahead has a guide", () => {
    const both = [guide({ course_id: "c1", scope_label: "Midterm 2" }), guide({ course_id: "c1", scope_label: "Final Exam" })];
    const whole = offer(both, { e2: ["rec"] });
    expect(whole.exam).toBeNull();
    expect(whole.start.map(t => t.id)).toEqual(["rec", "loop", "arr"]);
  });
});

describe("restText", () => {
  it("counts what is left, and how much of it is not started", () => {
    expect(restText({ rest: 0, restNotStarted: 0 })).toBe("");
    expect(restText({ rest: 7, restNotStarted: 7 })).toBe("+7 concepts not studied yet");
    expect(restText({ rest: 1, restNotStarted: 1 })).toBe("+1 concept not studied yet");
    expect(restText({ rest: 2, restNotStarted: 0 })).toBe("+2 more concepts");
    expect(restText({ rest: 5, restNotStarted: 3 })).toBe("+5 more concepts, 3 not studied yet");
  });
});

describe("offerCopy", () => {
  it("names the exam and its date", () => {
    const copy = offerCopy({ exam: dated("e2", "Final Exam", "2026-12-15"), examsAhead: 1 }, "CS101", TODAY);
    expect(copy).toEqual({
      kicker: "Next guide · for your next exam",
      title: "Final Exam has no guide",
      body: "Exam on Tue, Dec 15. A guide gives the most room to the concepts you are weakest on.",
    });
  });

  it("offers the whole course, saying why", () => {
    expect(offerCopy({ exam: null, examsAhead: 2 }, "CS101", TODAY).body).toMatch(/^Every exam ahead has a guide\./);
    expect(offerCopy({ exam: null, examsAhead: 0 }, "CS101", TODAY)).toMatchObject({
      kicker: "Next guide · for the whole course",
      title: "A guide for all of CS101",
      body: "No exam dates yet. A guide for the whole course gives the most room to the concepts you are weakest on.",
    });
    expect(offerCopy({ exam: null, examsAhead: 0 }, "", TODAY).title).toBe("A guide for the whole course");
  });
});
