import { GuidesHomeSkeleton } from "@/components/studyGuide/home/GuidesHomeSkeleton";

// The Study guides page's first paint, on a full load and on every navigation
// to it: the page's own outline, not the shell's generic skeleton.
export default function StudyGuidesLoading() {
  return <GuidesHomeSkeleton />;
}
