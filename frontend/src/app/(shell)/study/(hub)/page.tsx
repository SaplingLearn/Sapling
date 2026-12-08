import { Suspense } from "react";
import { Study } from "@/components/screens/Study";
import { StudyHubSkeleton } from "@/components/study/StudyHubSkeleton";

// In the (hub) route group so its loading.tsx wraps /study alone: one in
// study/ would also stand in front of /study/guide and its guides.
export default function StudyPage() {
  return (
    <Suspense fallback={<StudyHubSkeleton />}>
      <Study />
    </Suspense>
  );
}
