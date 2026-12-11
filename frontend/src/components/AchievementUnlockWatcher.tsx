"use client";

import { useUser } from "@/context/UserContext";
import { useAchievementUnlockWatcher } from "@/lib/useAchievementUnlockWatcher";
import { AchievementToastStack } from "./achievements/AchievementToasts";

export function AchievementUnlockWatcher() {
  const { userId } = useUser();
  useAchievementUnlockWatcher(userId);
  return <AchievementToastStack />;
}
