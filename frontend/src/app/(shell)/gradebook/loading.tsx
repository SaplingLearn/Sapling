import { GradebookLandingLoading } from "@/components/screens/Gradebook/LandingSkeleton";

// Grades' first paint, on a full load and on every navigation to it: its
// TopBar, semester row and card grid as placeholders, not the shell's
// generic skeleton.
export default function Loading() {
  return <GradebookLandingLoading />;
}
