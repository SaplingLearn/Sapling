"use client";

import { useUser } from "@/context/UserContext";
import { useAchievementUnlockWatcher } from "@/lib/useAchievementUnlockWatcher";
import { useFeatureShown } from "@/lib/useFeatureShown";

/** The unlock popup's poller; it stays off while hide_achievements hides Achievements. */
export function AchievementUnlockWatcher() {
  const { userId } = useUser();
  const shown = useFeatureShown("hide_achievements");
  useAchievementUnlockWatcher(shown ? userId : "");
  return null;
}
