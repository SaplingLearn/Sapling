import { QuizHomePageSkeleton } from "@/components/quizV2/QuizPageSkeletons";

// The Quizzes page's first paint, on a full load and on every navigation to
// it: the Study frame over its sections in outline, not the shell's generic one.
export default function QuizLoading() {
  return <QuizHomePageSkeleton />;
}
