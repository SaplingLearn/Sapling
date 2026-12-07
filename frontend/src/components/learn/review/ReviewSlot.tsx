"use client";
// Study's review queue under the rebuilt head and its course scope
// (ReviewHead.tsx); the queue is keyed on the scope, so a new pick starts
// that course's queue fresh.
import React, { useState } from "react";
import type { EnrolledCourse } from "@/lib/api";
import { DueQueue } from "../DueQueue";

export function ReviewSlot({ userId, courses }: { userId: string; courses: readonly EnrolledCourse[] }) {
  const [scope, setScope] = useState("");
  // A course that left the list (a new semester) falls back to every course.
  const value = courses.some((c) => c.course_id === scope) ? scope : "";
  return (
    <DueQueue key={value || "all"} userId={userId} courseId={value || undefined}
      scope={{ courses, value, onChange: setScope }} />
  );
}
