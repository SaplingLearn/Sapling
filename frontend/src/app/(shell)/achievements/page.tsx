import { Suspense } from "react";
import { Achievements } from "@/components/screens/Achievements";
import { AchievementsSkeleton } from "@/components/screens/achievements/AchievementsSkeleton";

export default function AchievementsPage() {
  // Suspense: the screen reads ?badge= (an unlock toast's link).
  return (
    <Suspense fallback={<AchievementsSkeleton />}>
      <Achievements />
    </Suspense>
  );
}
