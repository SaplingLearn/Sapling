"use client";
/**
 * Everything a Study list page (Quizzes, Flashcards, Study guides) needs for
 * its frame: the student's courses this term, the course the page is on, and
 * the Study sidebar's props, built the way the hub builds them.
 *
 * The course comes from the URL (`?course=`); a course the student does not
 * have this term falls back to the first, as on the hub. Picking another one
 * in the sidebar rewrites `?course=` in place (every other param stays).
 *
 * The sidebar's rows are the hub's (./sidebarModel.ts over the same reads), and
 * "All concepts" is always the selected one: a list page is about the whole
 * course. Picking an exam or quiz opens the Study page with it selected
 * (`/study?course=&exam=`). "Add an exam or quiz" and "Edit dates" open the
 * hub's own dates editor here (`editor`: the page mounts
 * `<DatesEditorModal>` while `editor.drafts` is set, which StudyListShell does).
 *
 * `hide_study` hides Study (and with it every row's destination), so the
 * sidebar is left out (`sidebar: null`) while it is on; that is the Quiz page
 * only, the other two are Study's own and hidden with it.
 */
import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { studyHref } from "@/lib/toolHrefs";
import { courseInTerm, useActiveSemester } from "@/lib/useActiveSemester";
import { ALL_TAB, assessmentsForCourse, courseLabel, upcomingOf } from "../hubModel";
import { sidebarGroups } from "../sidebarModel";
import { categoriesFromChecklist, conceptsForCourse, type Concept } from "../studyModel";
import type { StudySidebarProps } from "../StudySidebar";
import { useDatesEditor, type DatesEditor } from "../useDatesEditor";
import { useConceptGraph, useCourseOutline, useDailyGoal, useStudyDates } from "../useStudyData";

export interface ListShell {
  userId: string;
  /** The student's courses this term. */
  courses: EnrolledCourse[];
  /** False until the course list has been read (or failed). */
  coursesReady: boolean;
  /** The course the page is on; null with no courses (or not read yet). */
  course: EnrolledCourse | null;
  /** The course's short name ("CS 111"); "" with none. */
  label: string;
  /** The active term ("" for all), and whether it has been read. */
  semester: string;
  semesterReady: boolean;
  /** The course's concepts, with mastery (the hub's `topics`); [] until read. */
  topics: Concept[];
  /** The Study sidebar's props; null while hide_study hides Study. */
  sidebar: StudySidebarProps | null;
  /** The dates editor the sidebar opens (the shell mounts its modal). */
  editor: DatesEditor;
  /** Rewrites `?course=` in place. */
  pickCourse: (courseId: string) => void;
  today: Date;
}

export function useListShell(opts: { today?: Date } = {}): ListShell {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { flags, ready: flagsReady } = useFlagMap();
  const studyShown = flagsReady && flags.hide_study !== "on";
  const { userId, userReady } = useUser();
  const today = React.useMemo(() => opts.today ?? new Date(), [opts.today]);

  const coursesRead = useRead(userReady && userId ? reads.courses(userId) : null);
  const allCourses = React.useMemo(() => coursesRead.data?.courses ?? [], [coursesRead.data]);
  const coursesReady = coursesRead.data !== undefined || !!coursesRead.error;
  const [semester, , semesterReady] = useActiveSemester();
  const courses = React.useMemo(
    () => (semester ? allCourses.filter(c => courseInTerm(c, semester)) : allCourses),
    [allCourses, semester],
  );
  const wanted = params.get("course");
  const course = courses.find(c => c.course_id === wanted) || courses[0] || null;
  const cid = course?.course_id ?? "";

  const { graph } = useConceptGraph(userId, semester, semesterReady);
  const { outline, links, ready: outlineReady, reload: reloadOutline } = useCourseOutline(userId, cid, semester, semesterReady);
  const dates = useStudyDates(userId);
  const goal = useDailyGoal(userId);

  const topics = React.useMemo(
    () => (graph && cid ? conceptsForCourse(graph.nodes, graph.edges, cid, today, categoriesFromChecklist(outline)) : []),
    [graph, cid, today, outline],
  );
  const list = React.useMemo(() => assessmentsForCourse(dates.assignments, cid), [dates.assignments, cid]);
  const groups = React.useMemo(
    () => sidebarGroups({ list, topics, links, linksReady: outlineReady, today }),
    [list, topics, links, outlineReady, today],
  );
  const editor = useDatesEditor({ userId, courseId: cid, list, today, reload: dates.reloadAssignments, onWritten: reloadOutline });

  const pickCourse = React.useCallback((id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("course", id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }, [params, pathname, router]);

  const onSelect = React.useCallback((id: string) => {
    if (id === ALL_TAB || !cid) return;
    router.push(studyHref(cid, { exam: id }));
  }, [cid, router]);

  const courseNote = React.useCallback((c: EnrolledCourse) => {
    const n = upcomingOf(assessmentsForCourse(dates.assignments, c.course_id), today).length;
    return n > 0 ? `${n} upcoming` : null;
  }, [dates.assignments, today]);

  const sidebar: StudySidebarProps | null = studyShown && course
    ? {
        courses, courseId: cid, onPickCourse: pickCourse, courseNote,
        groups, selectedId: null, onSelect,
        onAdd: () => editor.open(true), onManage: () => editor.open(false),
        daily: goal.daily, onSaveGoal: goal.saveGoal,
      }
    : null;

  return {
    userId, courses, coursesReady, course, label: course ? courseLabel(course) : "",
    semester, semesterReady, topics, sidebar, editor, pickCourse, today,
  };
}
