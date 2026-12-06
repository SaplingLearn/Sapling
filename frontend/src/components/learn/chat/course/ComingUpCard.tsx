"use client";
// The course page's Coming up card: the course's dated work, each row starting
// a session that prepares for it, and "Set up from syllabus" (the gradebook's
// syllabus import, which reads the dates out of the syllabus).
import React, { useState } from "react";
import type { Assignment } from "@/lib/api";
import { useUser } from "@/context/UserContext";
import { useFlag } from "@/context/FlagsContext";
import { SyllabusUploadFlow } from "@/components/Gradebook/SyllabusUploadFlow";
import { LoadFailed } from "../../tutor/TutorPages";
import { dueDate } from "../../tutor/course";
import { Button } from "@/components/ui";
import { CourseCard, CourseNote, CourseRow, CourseRows } from "./CourseCard";

export const COMING_UP_COPY = {
  comingUp: "Coming up",
  fromSyllabus: "Set up from syllabus",
  nothingUp: "Nothing coming up.",
};

export function ComingUpCard({ upcoming, onPrepare }: {
  upcoming: { items: Assignment[] | null; failed: boolean; retry: () => void };
  onPrepare: (title: string) => void;
}) {
  const { userId } = useUser();
  const gradesShown = useFlag("hide_grades") !== "on";
  const [syllabus, setSyllabus] = useState(false);
  return (
    <CourseCard label={COMING_UP_COPY.comingUp} labelId="chat-course-coming"
      action={gradesShown && (
        <Button variant="link" className="whitespace-nowrap" onClick={() => setSyllabus(true)} data-testid="chat-course-syllabus">
          {COMING_UP_COPY.fromSyllabus}
        </Button>
      )}>
      {upcoming.failed ? <LoadFailed testId="chat-course-upcoming-error" what="what's coming up" onRetry={upcoming.retry} />
        : upcoming.items === null ? null : upcoming.items.length > 0 ? (
          <CourseRows>
            {upcoming.items.map((a) => (
              <CourseRow key={a.id} name={a.title} note={dueDate(a.due_date)} onClick={() => onPrepare(a.title)}
                testId={`chat-course-due-${a.id}`} />
            ))}
          </CourseRows>
        ) : <CourseNote>{COMING_UP_COPY.nothingUp}</CourseNote>}
      {syllabus && userId && <SyllabusUploadFlow open userId={userId} onClose={() => setSyllabus(false)} />}
    </CourseCard>
  );
}
