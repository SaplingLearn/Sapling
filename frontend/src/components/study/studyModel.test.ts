import { describe, it, expect } from "vitest";
import { applySkill } from "@/lib/levels";
import type { AssessmentConcepts } from "@/lib/topicChecklistApi";
import {
  conceptsForCourse,
  categoriesFromChecklist,
  roadmapGroups,
  OTHER_GROUP,
  classifyAssessment,
  readiness,
  conceptIdsForExam,
  dueReviewsFromNext,
  dueReviewsQuizHref,
  examQueue,
  examQueueFromNext,
  examScope,
  readinessBand,
  studyQueue,
  quickReviews,
  daysTo,
  fmtDow,
} from "./studyModel";
import { SIGNAL_COLOR, SIGNAL_GLYPH, SIGNAL_LABEL, SIGNAL_ORDER, ST_LABEL, STATUS_ORDER } from "./studyModel";

const NOW = new Date(2026, 10, 8, 12);
const node = (id: string, tier: string, score: number, extra: Record<string, unknown> = {}) => ({
  id, course_id: "c1", concept_name: id.toUpperCase(), mastery_tier: tier, mastery_score: score, ...extra,
});

describe("conceptsForCourse", () => {
  const nodes = [
    node("a", "mastered", 0.9),
    node("b", "learning", 0.5),
    node("c", "unexplored", 0),
    { id: "subject_root__c1", course_id: "c1", is_subject_root: true, mastery_tier: "subject_root" },
    { ...node("x", "mastered", 1), course_id: "other" },
  ];
  const edges = [
    { source: "a", target: "b", relationship_type: "prerequisite" },
    { source: "b", target: "c", relationship_type: "builds_on" },
    { source: "a", target: "c", relationship_type: "related" },
  ];

  it("keeps the course's concepts, maps tiers, and layers by prerequisite depth", () => {
    const cs = conceptsForCourse(nodes, edges, "c1", NOW);
    expect(cs.map(c => [c.id, c.st, c.m, c.group])).toEqual([
      ["a", "mastered", 90, "Foundations"],
      ["b", "progress", 50, "Core Methods"],
      ["c", "new", 0, "Building On"],
    ]);
    // "related" edges are not prerequisites.
    expect(cs[2].pre).toEqual(["b"]);
  });

  it("names roadmap columns from the checklist's categories when it covers the course", () => {
    // "Core" parents a + b; "Extras" parents c. Both are real categories.
    const cats = categoriesFromChecklist([
      { id: "core", name: "Core", parent_id: null, node_id: null },
      { id: "extras", name: "Extras", parent_id: null, node_id: null },
      { id: "t-a", name: "A", parent_id: "core", node_id: "a" },
      { id: "t-b", name: "B", parent_id: "core", node_id: "b" },
      { id: "t-c", name: "C", parent_id: "extras", node_id: "c" },
    ]);
    const cs = conceptsForCourse(nodes, edges, "c1", NOW, cats);
    expect(cs.map(c => [c.id, c.group])).toEqual([["a", "Core"], ["b", "Core"], ["c", "Extras"]]);
    expect(roadmapGroups(cs)).toEqual(["Core", "Extras"]);
  });

  it("orders columns by prerequisite depth, not by name", () => {
    // "Later" holds c (depth 2); "Early" holds a (depth 0). Alphabetically
    // "Early" already wins, so flip the names to prove depth is what decides.
    const cats = categoriesFromChecklist([
      { id: "zz", name: "Zebra Unit", parent_id: null, node_id: null },
      { id: "aa", name: "Alpha Unit", parent_id: null, node_id: null },
      { id: "t-a", name: "A", parent_id: "zz", node_id: "a" },
      { id: "t-b", name: "B", parent_id: "zz", node_id: "b" },
      { id: "t-c", name: "C", parent_id: "aa", node_id: "c" },
    ]);
    // Zebra = depths {0, 1} -> mean 0.5; Alpha = depth {2} -> mean 2.
    expect(roadmapGroups(conceptsForCourse(nodes, edges, "c1", NOW, cats)))
      .toEqual(["Zebra Unit", "Alpha Unit"]);
  });

  it("falls back to prerequisite layers when the checklist covers too little", () => {
    const cats = categoriesFromChecklist([
      { id: "core", name: "Core", parent_id: null, node_id: null },
      { id: "t-a", name: "A", parent_id: "core", node_id: "a" },
    ]);
    expect(cats.get("a")).toBe("Core");
    // One concept of three placed: the outline does not speak for this course.
    expect(conceptsForCourse(nodes, edges, "c1", NOW, cats).map(c => c.group))
      .toEqual(["Foundations", "Core Methods", "Building On"]);
  });

  it("places a covered concept outside every category in Other, last", () => {
    const cats = categoriesFromChecklist([
      { id: "core", name: "Core", parent_id: null, node_id: null },
      { id: "t-a", name: "A", parent_id: "core", node_id: "a" },
      { id: "t-b", name: "B", parent_id: "core", node_id: "b" },
      // A root that parents nothing is not a category.
      { id: "t-c", name: "C", parent_id: null, node_id: "c" },
    ]);
    expect(cats.has("c")).toBe(false);
    const cs = conceptsForCourse(nodes, edges, "c1", NOW, cats);
    expect(cs.map(c => c.group)).toEqual(["Core", "Core", OTHER_GROUP]);
    expect(roadmapGroups(cs)).toEqual(["Core", OTHER_GROUP]);
  });

  it("ignores a flat outline, which would give every concept its own column", () => {
    const cats = categoriesFromChecklist([
      { id: "t-a", name: "A", parent_id: null, node_id: "a" },
      { id: "t-b", name: "B", parent_id: null, node_id: "b" },
      { id: "t-c", name: "C", parent_id: null, node_id: "c" },
    ]);
    expect(cats.size).toBe(0);
    expect(conceptsForCourse(nodes, edges, "c1", NOW, cats).map(c => c.group))
      .toEqual(["Foundations", "Core Methods", "Building On"]);
  });

  it("takes the root ancestor, not the immediate parent", () => {
    const cats = categoriesFromChecklist([
      { id: "unit", name: "Unit One", parent_id: null, node_id: null },
      { id: "sub", name: "Sub", parent_id: "unit", node_id: null },
      { id: "t-a", name: "A", parent_id: "sub", node_id: "a" },
    ]);
    expect(cats.get("a")).toBe("Unit One");
  });

  it("survives a broken checklist hierarchy", () => {
    // A parent that is not in the outline, and a cycle.
    const cats = categoriesFromChecklist([
      { id: "t-a", name: "A", parent_id: "missing", node_id: "a" },
      { id: "t-b", name: "B", parent_id: "t-c", node_id: "b" },
      { id: "t-c", name: "C", parent_id: "t-b", node_id: "c" },
    ]);
    expect(cats.has("a")).toBe(false);
    expect(cats.size).toBeGreaterThanOrEqual(0);
  });

  it("warns when an unmastered concept rests on an unmastered prerequisite", () => {
    const cs = conceptsForCourse(nodes, edges, "c1", NOW);
    expect(cs[1].gap).toBe("");
    expect(cs[2].gap).toBe("Based on B, which isn't mastered yet. You can still start, but expect to revisit it.");
  });

  it("survives a prerequisite cycle", () => {
    const cyc = [
      { source: "a", target: "b", relationship_type: "prerequisite" },
      { source: "b", target: "a", relationship_type: "prerequisite" },
    ];
    expect(conceptsForCourse(nodes, cyc, "c1", NOW)).toHaveLength(3);
  });

  it("sums this week's mastery events into weekDelta", () => {
    const n = [node("a", "learning", 0.6, { mastery_events: [
      { delta: 0.1, created_at: new Date(2026, 10, 6).toISOString() },
      { delta: 0.3, created_at: new Date(2026, 9, 1).toISOString() },
    ] })];
    expect(conceptsForCourse(n, [], "c1", NOW)[0].weekDelta).toBeCloseTo(0.1);
  });

  it("takes the server's week_delta over the event sum, which only sees the last five events", () => {
    // Six +0.05 moves this week; the payload carries the last five of them.
    const lastFive = Array.from({ length: 5 }, () => ({ delta: 0.05, created_at: new Date(2026, 10, 6).toISOString() }));
    const withTotal = conceptsForCourse([node("a", "learning", 0.6, { mastery_events: lastFive, week_delta: 0.3 })], [], "c1", NOW);
    expect(withTotal[0].weekDelta).toBeCloseTo(0.3);
    // A node that did not move says 0, and that is taken as said.
    const still = conceptsForCourse([node("a", "learning", 0.6, { mastery_events: lastFive, week_delta: 0 })], [], "c1", NOW);
    expect(still[0].weekDelta).toBe(0);
    // An older payload without the field keeps the event sum.
    const older = conceptsForCourse([node("a", "learning", 0.6, { mastery_events: lastFive })], [], "c1", NOW);
    expect(older[0].weekDelta).toBeCloseTo(0.25);
    const odd = conceptsForCourse([node("a", "learning", 0.6, { mastery_events: lastFive, week_delta: null })], [], "c1", NOW);
    expect(odd[0].weekDelta).toBeCloseTo(0.25);
  });
});

describe("assessments", () => {
  it("classifies exams, quizzes and homework", () => {
    expect(classifyAssessment("exam", "Midterm")).toBe("Exam");
    expect(classifyAssessment("quiz", "Quiz 5")).toBe("Quiz");
    expect(classifyAssessment("other", "Final Exam")).toBe("Exam");
    expect(classifyAssessment("other", "Problem Set 6")).toBe("Homework");
    expect(classifyAssessment(null, "Weekly quiz")).toBe("Quiz");
  });
  it("counts days and formats dates", () => {
    expect(daysTo("2026-11-13", NOW)).toBe(5);
    expect(fmtDow("2026-11-13")).toBe("Fri, Nov 13");
    // Exam tabs pass today: a date in another year carries its year.
    expect(fmtDow("2026-11-13", new Date(2026, 10, 8))).toBe("Fri, Nov 13");
    expect(fmtDow("2025-10-15", new Date(2026, 10, 8))).toBe("Wed, Oct 15, 2025");
  });
});

describe("readiness and queue", () => {
  const cs = conceptsForCourse(
    [node("a", "mastered", 0.9), node("b", "struggling", 0.3), node("c", "learning", 0.6)],
    [], "c1", NOW,
  );
  it("readiness is mean mastery", () => {
    expect(readiness(cs).pct).toBe(60);
  });
  it("struggling comes before learning", () => {
    expect(studyQueue(cs).map(c => c.id)).toEqual(["b", "c"]);
  });
  it("quick reviews pick stale or weak studied concepts", () => {
    const stale = conceptsForCourse(
      [node("a", "mastered", 0.95, { last_studied_at: new Date(2026, 9, 20).toISOString() }),
       node("b", "mastered", 0.95, { last_studied_at: new Date(2026, 10, 7).toISOString() })],
      [], "c1", NOW,
    );
    const qr = quickReviews(stale, NOW);
    expect(qr.map(x => x.t.id)).toEqual(["a"]);
    expect(qr[0].ago).toBe(19);
  });

  it("dueReviewsFromNext keeps learner-next due order and skips unknown ids", () => {
    const due = dueReviewsFromNext(cs, ["c", "missing", "b"], NOW);
    expect(due.map(x => x.t.id)).toEqual(["c", "b"]);
  });

  it("dueReviewsQuizHref deep-links the due[] queue (W8.3b / W3.3c)", () => {
    expect(dueReviewsQuizHref("c1", [])).toBeNull();
    expect(dueReviewsQuizHref("c1", ["arr", "loop"])).toBe(
      "/quiz?scope=due&queue=arr%2Cloop&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1",
    );
  });

  it("dueReviewsQuizHref falls back to course+start when wrap-up has no due ids (W3.3b)", () => {
    expect(dueReviewsQuizHref("c1", [], { courseStartIfEmpty: true })).toBe(
      "/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1",
    );
  });
});

describe("conceptIdsForExam", () => {
  it("is empty with no links, or no exam", () => {
    expect(conceptIdsForExam({}, "e1").size).toBe(0);
    expect(conceptIdsForExam(undefined, "e1").size).toBe(0);
    expect(conceptIdsForExam({ e1: ["a"] }, null).size).toBe(0);
    expect(conceptIdsForExam({ e1: ["a"] }, undefined).size).toBe(0);
  });

  it("is the checklist's concepts for that exam, past or ahead, once each", () => {
    // The server's map names a past exam too (backend/services/assessment_links.py).
    const links = { past: ["a"], soon: ["a", "b", "a"], far: ["b"] };
    expect([...conceptIdsForExam(links, "past")]).toEqual(["a"]);
    expect([...conceptIdsForExam(links, "soon")]).toEqual(["a", "b"]);
    expect(conceptIdsForExam(links, "other").size).toBe(0);
  });
});

describe("readinessBand", () => {
  const cs = conceptsForCourse(
    [node("a", "mastered", 0.9), node("b", "struggling", 0.3), node("c", "learning", 0.6)],
    [], "c1", NOW,
  );
  // NOW is Nov 8.
  const exam = { id: "e1", title: "Midterm", iso: "2026-11-13" };

  it("is the exam's own concepts, named for the exam, when the checklist links some", () => {
    const band = readinessBand(cs, { e1: ["b", "c"] }, exam, "CS101", NOW);
    expect(band.label).toBe("Ready for Midterm");
    expect(band.note).toBeNull();
    expect(band.concepts.map(c => c.id).sort()).toEqual(["b", "c"]);
    expect(readiness(band.concepts).pct).toBe(45); // not the course's 60
  });

  it("is the whole course, named for the course, when the exam has no concepts", () => {
    const unlinked: AssessmentConcepts[] = [
      {},
      { other: ["b"] },
      { e1: [] },
      // Linked, but to a node that is not one of this course's concepts.
      { e1: ["elsewhere"] },
    ];
    for (const links of unlinked) {
      const band = readinessBand(cs, links, exam, "CS101", NOW);
      // Named for the EXAM either way; the note is what says the figure under
      // it is the whole course's.
      expect(band.label).toBe("Ready for Midterm");
      expect(band.note).toBe("No topics are linked to Midterm yet.");
      expect(band.concepts).toBe(cs);
    }
  });

  it("with no exam selected it is the course's mastery", () => {
    const band = readinessBand(cs, { e1: ["b"] }, null, "CS101", NOW);
    expect(band).toEqual({ concepts: cs, label: "CS101 Mastery", note: null });
  });

  it("an exam already sat is its coverage, not something to be ready for", () => {
    const links = { e1: ["b", "c"] };
    const label = (iso: string) => readinessBand(cs, links, { ...exam, iso }, "CS101", NOW).label;
    expect(label("2026-11-07")).toBe("Midterm coverage");
    expect(label("2026-11-08")).toBe("Ready for Midterm"); // today still counts
    const past = readinessBand(cs, links, { ...exam, iso: "2026-10-01" }, "CS101", NOW);
    expect(past.concepts.map(c => c.id).sort()).toEqual(["b", "c"]);
    expect(past.note).toBeNull();
    // A past exam with nothing linked is still named for the exam, and the
    // note says the figure under it is the whole course's.
    expect(readinessBand(cs, {}, { ...exam, iso: "2026-10-01" }, "CS101", NOW))
      .toMatchObject({ label: "Midterm coverage", note: "No topics are linked to Midterm yet." });
  });
});

describe("examScope", () => {
  const cs = conceptsForCourse(
    [node("a", "mastered", 0.9), node("b", "struggling", 0.3), node("c", "learning", 0.6)],
    [], "c1", NOW,
  );
  const exam = { id: "e1", title: "Midterm" };

  it("is the exam's title and its concepts among the course's", () => {
    // "elsewhere" is on the exam, but not one of this course's concepts: not counted.
    const scope = examScope(cs, { e1: ["b", "c", "elsewhere"], e2: ["a", "c"] }, exam);
    expect(scope).toMatchObject({ id: "e1", title: "Midterm" });
    expect([...scope!.ids].sort()).toEqual(["b", "c"]);
  });

  it("is null when the checklist links none of the course's concepts to the exam", () => {
    const unlinked: AssessmentConcepts[] = [{}, { other: ["b"] }, { e1: [] }, { e1: ["elsewhere"] }];
    for (const links of unlinked) {
      expect(examScope(cs, links, exam)).toBeNull();
    }
  });

  it("is null with no exam selected", () => {
    expect(examScope(cs, { e1: ["b"] }, null)).toBeNull();
  });
});

describe("examQueue", () => {
  // The course's own queue: r (struggling), q then p (learning, lowest mastery
  // first), n (not started), and last the not-started concept that rests on an
  // unmastered one.
  const cs = conceptsForCourse(
    [
      node("m", "mastered", 0.95),
      node("p", "learning", 0.6),
      node("q", "learning", 0.4),
      node("r", "struggling", 0.3),
      node("n", "unexplored", 0),
      node("blocked", "unexplored", 0),
    ],
    [{ source: "p", target: "blocked", relationship_type: "prerequisite" }],
    "c1", NOW,
  );
  const scope = (...ids: string[]) => ({ id: "e1", title: "Midterm", ids: new Set(ids) });
  const ids = (list: { id: string }[]) => list.map(c => c.id);

  it("with no exam scope it is the course's queue", () => {
    expect(ids(studyQueue(cs))).toEqual(["r", "q", "p", "n", "blocked"]);
    expect(examQueue(cs, null)).toEqual({ queue: studyQueue(cs), fallback: false });
  });

  it("is the exam's concepts only, in the queue's own order", () => {
    // Given out of order, and with a mastered concept that is never queued.
    const q = examQueue(cs, scope("blocked", "m", "p", "n", "q"));
    expect(ids(q.queue)).toEqual(["q", "p", "n", "blocked"]);
    expect(q.fallback).toBe(false);
    // The course's first pick (r) is not on the exam, so it is not Up Next.
    expect(q.queue[0].id).toBe("q");
  });

  it("falls back to the course's queue, and says so, once the exam's concepts are all mastered", () => {
    const q = examQueue(cs, scope("m"));
    expect(q.fallback).toBe(true);
    expect(q.queue).toEqual(studyQueue(cs));
  });

  it("is empty, with nothing to fall back to, when the whole course is mastered", () => {
    const done = conceptsForCourse([node("a", "mastered", 0.9), node("b", "mastered", 0.95)], [], "c1", NOW);
    expect(examQueue(done, scope("a"))).toEqual({ queue: [], fallback: false });
    expect(examQueue(done, null)).toEqual({ queue: [], fallback: false });
  });

  it("examQueueFromNext follows learner-next order, then exam scope", () => {
    const q = examQueueFromNext(cs, scope("p", "n", "q"), ["n", "r", "q", "p"]);
    expect(ids(q.queue)).toEqual(["n", "q", "p"]);
    expect(q.fallback).toBe(false);
  });

  it("examQueueFromNext never calls an exam mastered because learner-next names none of its concepts", () => {
    // A 0%-ready exam: its concepts are not started, and learner-next (due,
    // misconceptions, ready) lists none of them. Up Next is the exam's own.
    const fresh = conceptsForCourse(
      [node("a", "mastered", 0.9), node("b", "unexplored", 0), node("c", "unexplored", 0)], [], "c1", NOW,
    );
    expect(readiness(fresh.filter(t => t.id !== "a")).pct).toBe(0);
    const q = examQueueFromNext(fresh, scope("b", "c"), ["a"]);
    expect(q.fallback).toBe(false);
    expect(ids(q.queue).sort()).toEqual(["b", "c"]);
    // Once the exam's concepts ARE all mastered, the course's learner-next order follows.
    expect(examQueueFromNext(cs, scope("m"), ["r"])).toEqual({ queue: [cs.find(t => t.id === "r")], fallback: true });
  });

  it("examQueueFromNext falls back to the graph-tier queue when next has nothing in-course", () => {
    const q = examQueueFromNext(cs, null, ["other-course"]);
    expect(q).toEqual(examQueue(cs, null));
  });
});

// The hub reads the graph as getGraph hands it over: applySkill has made each
// concept's score its learner-model skill. A concept with a map score but no
// graded answer (skill null) is Not started and counts 0 toward readiness, so
// the map's stored score alone never lifts it (the study-hub E2E broke on
// exactly this when the loop flags went and the rich seed had map scores only).
describe("readiness on a skill graph", () => {
  it("is the mean skill, a concept with no evidence counting 0 whatever its map score", () => {
    const graph = applySkill({
      nodes: [
        node("a", "mastered", 0.96, { skill: 0.96 }),
        node("b", "learning", 0.6, { skill: 0.6 }),
        node("c", "learning", 0.8, { skill: null }),
      ],
    });
    const cs = conceptsForCourse(graph.nodes, [], "c1", NOW);
    expect(cs.map((c) => [c.st, c.m])).toEqual([["mastered", 96], ["progress", 60], ["new", 0]]);
    expect(readiness(cs).pct).toBe(52);
  });
});

describe("signals (build spec 7.4)", () => {
  it("names the three signals in the app's words, each with a colour and a glyph", () => {
    expect(SIGNAL_ORDER).toEqual(["mix_up", "stuck", "resting"]);
    expect(SIGNAL_ORDER.map((k) => SIGNAL_LABEL[k])).toEqual(["Mix-up", "Stuck", "Resting"]);
    expect(SIGNAL_COLOR).toEqual({ mix_up: "var(--state-struggle)", stuck: "var(--warn)", resting: "var(--state-progress)" });
    for (const k of SIGNAL_ORDER) expect(SIGNAL_GLYPH[k]).toMatch(/^M[\d ]/);
  });

  it("leaves the four statuses as they were", () => {
    expect(STATUS_ORDER).toEqual(["mastered", "progress", "review", "new"]);
    expect(ST_LABEL).toEqual({ mastered: "Mastered", progress: "Learning", review: "Struggling", new: "Not Started" });
  });
});
