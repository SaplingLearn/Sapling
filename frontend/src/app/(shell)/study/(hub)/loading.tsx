import { StudyHubSkeleton } from "@/components/study/StudyHubSkeleton";

// The Study hub's first paint, on a full load and on every navigation to it:
// the hub's own skeleton, not the shell's generic one.
export default function StudyLoading() {
  return <StudyHubSkeleton />;
}
