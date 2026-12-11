"use client";

/**
 * Which course the Quizzes page is on.
 *
 * The Study list shell decides it (`?course=`, else the term's first course)
 * and its sidebar picker changes it. One case is the quiz's own: a link that
 * names concepts and no course, which is how every "Quiz this concept" button
 * links (`lib/quiz/source.ts::buildQuizHref`). The concept says which course
 * it is, so the page reads the concept's course off the student's graph (the
 * shell's own read, shared) and moves `?course=` there before it reads
 * anything of its own. A concept the graph cannot place in one of this term's
 * courses keeps the old launcher's answer: every course, so the concept is
 * still found.
 */

import React from "react";

import { useListShell, type ListShell } from "@/components/study/shell/useListShell";
import type { QuizV2Entry } from "@/lib/quizV2/entry";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";

export interface QuizCourse {
  shell: ListShell;
  /** The course the quiz reads are scoped to; null is every course. */
  courseId: string | null;
  /** False while the course list, the term or a linked concept's course could
   *  still change the answer: nothing course-scoped is read until it is true. */
  known: boolean;
  /** The course's short name, or "" for every course. */
  label: string;
}

export function useQuizCourse(entry: QuizV2Entry): QuizCourse {
  const shell = useListShell();
  const { userId, courses, course, coursesReady, semester, semesterReady, pickCourse } = shell;
  const linkedOnly = entry.concepts.length > 0 && !entry.courseId;
  const graph = useRead(linkedOnly && userId && semesterReady ? reads.graph(userId, semester) : null);

  // undefined: still reading; null: no course of this term holds it.
  const linkedCourse = React.useMemo<string | null | undefined>(() => {
    if (!linkedOnly) return undefined;
    if (graph.data === undefined) return graph.error ? null : undefined;
    const node = (graph.data.nodes ?? []).find((n) => n.id === entry.concepts[0]);
    const id = node?.course_id ?? null;
    return id && courses.some((c) => c.course_id === id) ? id : null;
  }, [linkedOnly, graph.data, graph.error, entry.concepts, courses]);

  const here = course?.course_id ?? null;
  const moving = Boolean(linkedCourse) && linkedCourse !== here;
  React.useEffect(() => {
    if (linkedCourse && moving) pickCourse(linkedCourse);
  }, [linkedCourse, moving, pickCourse]);

  const everyCourse = linkedOnly && linkedCourse === null;
  const resolving = linkedOnly && (linkedCourse === undefined || moving);
  return {
    shell,
    courseId: everyCourse ? null : here,
    known: coursesReady && semesterReady && !resolving,
    label: everyCourse ? "" : shell.label,
  };
}
