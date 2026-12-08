"use client";

import React from "react";
import Link from "next/link";
import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { getAllAssignments, type Assignment, type EnrolledCourse } from "@/lib/api";
import { studyGuideHref } from "@/lib/toolHrefs";
import { courseInTerm, useActiveSemester } from "@/lib/useActiveSemester";
import { daysUntil } from "../../tutor/milestones";
import { CourseNote, CourseSection } from "./Section";

export function CourseAssignments({ course }: { course: EnrolledCourse }) {
  const { userId } = useUser();
  const [activeSemester] = useActiveSemester();
  const semester = activeSemester && courseInTerm(course, activeSemester) ? activeSemester : course.term;
  const guidesVisible = useFlag("hide_study") !== "on";
  const label = React.useId();
  const [data, setData] = React.useState<{ key: string; assignments: Assignment[] | null } | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const key = JSON.stringify([userId, course.course_id, semester]);

  React.useEffect(() => {
    if (!userId) return;
    let active = true;
    getAllAssignments(userId).then(({ assignments }) => {
      if (!active) return;
      setData({
        key,
        assignments: assignments.filter(assignment =>
          assignment.course_id === course.course_id &&
          (!semester || !assignment.semester || assignment.semester === semester)),
      });
    }).catch(() => {
      if (active) setData({ key, assignments: null });
    });
    return () => { active = false; };
  }, [userId, course.course_id, semester, key, attempt]);

  if (data?.key !== key) return null;
  if (data.assignments === null) {
    return (
      <CourseSection label="Upcoming assignments" labelId={label}>
        <CourseNote>
          Couldn’t load upcoming assignments.{" "}
          <button type="button" data-testid="learn-assignments-retry" className="btn btn--ghost" onClick={() => setAttempt(value => value + 1)}>Try again</button>
        </CourseNote>
      </CourseSection>
    );
  }
  const today = new Date();
  const upcoming = data.assignments.flatMap(assignment => {
    const dueDate = assignment.due_date;
    return dueDate && daysUntil(dueDate, today) >= 0 ? [{ assignment, dueDate }] : [];
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  if (!upcoming.length) return null;

  return (
    <CourseSection label="Upcoming assignments" labelId={label}>
      <ul className="m-0 list-none divide-y divide-border p-0">
        {upcoming.map(({ assignment, dueDate }) => (
          <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="break-words text-md text-text">{assignment.title}</div>
              <time className="text-sm text-text-muted" dateTime={dueDate}>
                {new Date(`${dueDate}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
              </time>
            </div>
            {guidesVisible && (
              <Link className="btn btn--ghost shrink-0" href={studyGuideHref({
                course: course.course_id, assignment: assignment.id, semester: assignment.semester ?? semester,
              })} aria-label={`Create study guide for ${assignment.title}`}>
                Create study guide
              </Link>
            )}
          </li>
        ))}
      </ul>
    </CourseSection>
  );
}
