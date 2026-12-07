import { GradebookCourseLoading } from "@/components/screens/Gradebook/CourseSkeleton";

// A course's first paint, on a full load and on every navigation to it: the
// course page's own skeleton (without this, the Grades landing's loading.tsx
// one level up would stand in for it).
export default function Loading() {
  return <GradebookCourseLoading />;
}
