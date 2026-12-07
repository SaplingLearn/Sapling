import { QuizPageSkeleton } from "@/components/quiz/home/QuizHomeSkeleton";

// The quiz page's first paint, on a full load and on every navigation to it:
// its TopBar over the home's columns in outline, not the shell's generic one.
export default function QuizLoading() {
  return <QuizPageSkeleton />;
}
