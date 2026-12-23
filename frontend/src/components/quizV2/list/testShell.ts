/**
 * The Study list shell as the Quizzes page's tests see it: the courses, which
 * one `?course=` picks (else the first), and a `pickCourse` spy. The real
 * shell's reads (graph, outline, dates, goal) are the Study pages' own and
 * tested there.
 */

import type { ListShell } from "@/components/study/shell/useListShell";

export interface ShellState {
  courses: { course_id: string; course_code: string; course_name: string }[];
  ready: boolean;
  pick: (id: string) => void;
}

export function fakeShell(state: ShellState, params: URLSearchParams): ListShell {
  const wanted = params.get("course");
  const course = state.courses.find((c) => c.course_id === wanted) ?? state.courses[0] ?? null;
  return {
    userId: "u1",
    courses: state.courses,
    coursesReady: state.ready,
    course,
    label: course ? course.course_code : "",
    semester: "",
    semesterReady: state.ready,
    topics: [],
    sidebar: null,
    editor: { drafts: null },
    pickCourse: state.pick,
    today: new Date(2026, 11, 8, 15),
  } as unknown as ListShell;
}
