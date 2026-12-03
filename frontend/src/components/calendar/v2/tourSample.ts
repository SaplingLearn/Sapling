import type { Assignment } from "@/lib/api";
import { addDays, isoOf } from "./calendarModel";

const SAMPLE_PREFIX = "tour-sample-";

export function isCalendarTourSample(id: string) {
  return id.startsWith(SAMPLE_PREFIX);
}

export function calendarTourAssignments(today: Date): Assignment[] {
  return [
    {
      id: `${SAMPLE_PREFIX}reading`,
      user_id: "",
      title: "Cell biology reading (sample)",
      due_date: isoOf(today),
      assignment_type: "homework",
      course_id: "tour-biology",
      course_code: "Biology",
      notes: "Read chapter 3 and bring one question about cell membranes.",
    },
    {
      id: `${SAMPLE_PREFIX}quiz`,
      user_id: "",
      title: "Statistics quiz (sample)",
      due_date: isoOf(addDays(today, 1)),
      assignment_type: "quiz",
      course_id: "tour-statistics",
      course_code: "Statistics",
      notes: "Review how to interpret the mean and median of a data set.",
    },
  ];
}
