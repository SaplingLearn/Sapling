"use client";
/**
 * Everything the hub's panels show for the selected course, derived from what
 * was loaded and what is selected. No fetching and no state of its own: the
 * rules live in ./studyModel.ts and ./hubModel.ts, this only decides what is
 * recomputed when.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { AssessmentConcepts, ChecklistTopic } from "@/lib/topicChecklistApi";
import {
  assessmentsForCourse,
  cardCounts,
  cardsOfCourse,
  conceptMarks,
  courseLabel,
  examTabs,
  capRoadmap,
  prerequisitesOf,
  roadmapColumns,
  type FlashcardRow,
} from "./hubModel";
import { sidebarGroups } from "./sidebarModel";
import type { StudyNext } from "@/lib/studyApi";
import { CONCEPTS_SHOWN } from "@/lib/conceptCap";
import {
  categoriesFromChecklist,
  conceptsForCourse,
  examQueue,
  examQueueFromNext,
  examScope,
  readiness,
  readinessBand,
  readyCount,
} from "./studyModel";
import type { PlannedConcept } from "@/lib/quiz/types";
import type { HubState } from "./useHubState";
import type { StudyGraph, StudyRecords } from "./useStudyData";

export function useHubView(input: {
  course: EnrolledCourse;
  graph: StudyGraph;
  cards: FlashcardRow[];
  records: StudyRecords;
  outline: ChecklistTopic[];
  /** Each exam's concepts, from the same checklist read. */
  links: AssessmentConcepts;
  /** That outline is the selected course's, not a previous course's or none yet. */
  outlineReady: boolean;
  st: HubState;
  today: Date;
  /**
   * W8.3: learner-next buckets. `null` = not read yet or the read failed →
   * the graph-tier queue for "Do this next".
   */
  learnerNext?: StudyNext | null;
}) {
  const { course, graph, cards, records, outline, links, outlineReady, st, today, learnerNext = null } = input;
  const { assignments } = records;
  const cid = course.course_id;
  const label = courseLabel(course);

  // Dated work: the sidebar lists it, and an exam or quiz can be selected there.
  const list = React.useMemo(() => assessmentsForCourse(assignments, cid), [assignments, cid]);
  const { exams, exam } = React.useMemo(() => examTabs(list, st.exam), [list, st.exam]);

  // Concepts, in the outline's categories when it has some.
  const topics = React.useMemo(
    () => conceptsForCourse(graph.nodes, graph.edges, cid, today, categoriesFromChecklist(outline)),
    [graph, cid, today, outline],
  );
  const byId = React.useMemo(() => new Map(topics.map(t => [t.id, t])), [topics]);

  // What the selected exam covers. The readiness figure, the concept list and
  // Up Next all follow it; with nothing linked they are the whole course's.
  // Until the outline is the selected course's, what the exam covers is not
  // known: the band names the exam over no figure yet, and Up Next waits,
  // rather than showing the whole course's figure with "No topics are linked
  // to <exam> yet." and then jumping when the outline lands.
  const scopePending = !outlineReady && exam !== null;
  const scope = React.useMemo(() => examScope(topics, links, exam), [topics, links, exam]);
  const upNext = React.useMemo(() => {
    if (scopePending) return { queue: [], fallback: false };
    if (learnerNext) {
      const ordered = [
        ...learnerNext.due,
        ...learnerNext.misconceptions,
        ...learnerNext.ready,
      ].map(c => c.node_id);
      return examQueueFromNext(topics, scope, ordered);
    }
    return examQueue(topics, scope);
  }, [scopePending, topics, scope, learnerNext]);
  const marks = conceptMarks(byId, upNext.queue[0] || null, st.topic, st.hover);
  const band = React.useMemo(() => {
    const full = readinessBand(topics, links, exam, label, today);
    return scopePending ? { ...full, concepts: [], note: null } : full;
  }, [scopePending, topics, links, exam, label, today]);

  // The sidebar's rows: each exam's own readiness, once the outline says what it covers.
  const sidebar = React.useMemo(
    () => sidebarGroups({ list, topics, links, linksReady: outlineReady, today }),
    [list, topics, links, outlineReady, today],
  );
  const cardCount = React.useMemo(() => cardCounts(cardsOfCourse(cards, cid)), [cards, cid]);
  const roadmapMarks = { ...marks, lvl: st.lvl, covered: scope?.ids };
  // The concept list shows up to CONCEPTS_SHOWN concepts and says so (lib/conceptCap.ts).
  const cap = capRoadmap(topics, roadmapMarks, st.allConcepts);

  return {
    label, list, exams, exam, sidebar,
    topics, byId, ...marks, scope, scopePending,
    // The exam Up Next has run out of: its queue is the rest of the course's.
    masteredExam: upNext.fallback && scope ? scope.title : null,
    focusPrereqs: prerequisitesOf(marks.focus, byId),
    band, ready: readiness(band.concepts), count: readyCount(band.concepts),
    /** Learner-next's entry for the focus concept (its reason), when it names it. */
    planned: plannedFor(learnerNext, marks.focus?.id ?? null),
    cardCount,
    columns: roadmapColumns(topics, roadmapMarks, cid, st.openCols, cap.visible),
    listCap: { total: cap.total, shown: cap.shown, mastered: cap.mastered, expanded: st.allConcepts, capable: cap.hidden > 0 || (st.allConcepts && cap.total > CONCEPTS_SHOWN) },
  };
}

/** Learner-next's entry for one concept, from whichever bucket names it. */
function plannedFor(next: StudyNext | null, id: string | null): PlannedConcept | null {
  if (!next || !id) return null;
  return [...next.due, ...next.misconceptions, ...next.ready].find(c => c.node_id === id) ?? null;
}
