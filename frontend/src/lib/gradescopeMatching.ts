import type { EnrolledCourse } from "./api/academics";
import {
  linkGradescopeCourse,
  listGradescopeLinks,
  syncGradescopeCourse,
  type GradescopeCourse,
} from "./api/gradescope";

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const termOf = (course: GradescopeCourse) =>
  course.semester && course.year ? normalize(`${course.semester} ${course.year}`) : "";
const saplingTerms = (sapling: readonly EnrolledCourse[]) =>
  new Set(sapling.flatMap(course => course.terms?.length ? course.terms : [course.term]).filter(Boolean).map(normalize));

export function matchGradescopeCourses(sapling: readonly EnrolledCourse[], gradescope: readonly GradescopeCourse[]) {
  const enrollments = sapling.flatMap(course =>
    [...new Set(course.terms?.length ? course.terms : [course.term])].map(semester => ({
      courseId: course.course_id,
      semester: semester || undefined,
      names: [course.course_code, course.course_name].map(normalize).filter(Boolean),
    })),
  );
  const candidates = gradescope.flatMap(course => {
    const names = [course.name, course.full_name].map(normalize).filter(Boolean);
    const term = termOf(course);
    const matches = enrollments.filter(enrollment =>
      names.some(name => enrollment.names.includes(name))
      && (!term || !enrollment.semester || term === normalize(enrollment.semester)),
    );
    return matches.length === 1 ? [{ ...matches[0], gradescopeId: course.id }] : [];
  });
  return candidates.filter(match => candidates.filter(other =>
    other.courseId === match.courseId && other.semester === match.semester,
  ).length === 1);
}

export async function syncMatchingGradescopeCourses(
  userId: string,
  sapling: readonly EnrolledCourse[],
  gradescope: readonly GradescopeCourse[],
) {
  const matches = matchGradescopeCourses(sapling, gradescope);
  let synced = 0;
  let failed = 0;
  const terms = new Map<string | undefined, Awaited<ReturnType<typeof listGradescopeLinks>>>();
  for (const { courseId, semester, gradescopeId } of matches) {
    try {
      const existing = terms.get(semester) ?? await listGradescopeLinks(userId, semester);
      terms.set(semester, existing);
      // A course the student already linked keeps its link, even to a
      // different Gradescope course: a name match never overrides their choice.
      if (!existing.links.some(link => link.sapling_course_id === courseId)) {
        await linkGradescopeCourse(userId, courseId, gradescopeId, semester);
      }
      const result = await syncGradescopeCourse(userId, courseId, semester);
      if (result.failed) failed += 1;
      else synced += 1;
    } catch {
      failed += 1;
    }
  }
  // Only courses in a term the student has in Sapling count as unmatched;
  // past semesters' Gradescope courses are expected to have no match.
  const enrolledTerms = saplingTerms(sapling);
  const matched = new Set(matches.map(match => match.gradescopeId));
  const unmatched = gradescope.filter(course => {
    const term = termOf(course);
    return !matched.has(course.id) && (!term || enrolledTerms.size === 0 || enrolledTerms.has(term));
  }).length;
  return { synced, failed, unmatched };
}
