import type { EnrolledCourse } from "./api/academics";
import {
  linkGradescopeCourse,
  listGradescopeLinks,
  syncGradescopeCourse,
  type GradescopeCourse,
} from "./api/gradescope";

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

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
    const term = course.semester && course.year ? normalize(`${course.semester} ${course.year}`) : "";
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
      const links = existing.links.filter(link => link.sapling_course_id === courseId);
      if (links.length !== 1 || links[0].gradescope_course_id !== gradescopeId) {
        await linkGradescopeCourse(userId, courseId, gradescopeId, semester);
      }
      const result = await syncGradescopeCourse(userId, courseId, semester);
      if (result.failed) failed += 1;
      else synced += 1;
    } catch {
      failed += 1;
    }
  }
  return { synced, failed, unmatched: gradescope.length - matches.length };
}
