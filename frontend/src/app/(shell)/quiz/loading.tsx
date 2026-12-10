import { QuizHomePageSkeleton } from "@/components/quizV2/QuizPageSkeletons";

// The quiz home's first paint, on a full load and on every navigation to it:
// its TopBar over the home's tiles in outline, not the shell's generic one.
export default function QuizLoading() {
  return <QuizHomePageSkeleton />;
}
