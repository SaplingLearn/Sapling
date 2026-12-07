import { TutorShellSkeleton } from "@/components/learn/tutor/TutorShellSkeleton";

// The tutor's first paint, on a full load and on every navigation to it: its
// sidebar, top bar and New session column in outline, not the shell's generic
// one. The same skeleton holds while Learn decides which tutor to show.
export default function LearnLoading() {
  return <TutorShellSkeleton />;
}
