import { fetchJSON } from './client';
import type { ActivityData, GamificationMe, LeaderboardRow } from '@/lib/types';

// XP, the leaderboard and the activity heatmap: backend/routes/gamification.py
// over services/gamification_service.py.

export const fetchGamificationMe = (userId: string) =>
  fetchJSON<GamificationMe>(`/api/gamification/me?user_id=${encodeURIComponent(userId)}`);

export const fetchLeaderboard = (userId: string, scope: 'everyone' | 'friends' | 'school') =>
  fetchJSON<{ rows: LeaderboardRow[]; you: LeaderboardRow | null; resets_at: string }>(
    `/api/gamification/leaderboard?user_id=${encodeURIComponent(userId)}&scope=${scope}`);

export const fetchActivity = (userId: string) =>
  fetchJSON<ActivityData>(`/api/gamification/activity?user_id=${encodeURIComponent(userId)}`);
