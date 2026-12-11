"use client";

import { useUser } from "@/context/UserContext";
import { useAchievementUnlockWatcher } from "@/lib/useAchievementUnlockWatcher";
import { useFeatureShown } from "@/lib/useFeatureShown";
import { AchievementToastStack } from "./achievements/AchievementToasts";

/** The unlock toasts' poller and stack; both stay off while hide_achievements hides Achievements. */
export function AchievementUnlockWatcher() {
  const { userId } = useUser();
  const shown = useFeatureShown("hide_achievements");
  useAchievementUnlockWatcher(shown ? userId : "");
  return shown ? <AchievementToastStack /> : null;
}
