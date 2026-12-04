/**
 * The Achievements page's Activity badges for the screens rail (variant c),
 * as the achievements read returns them for the sample student on Saturday
 * 17 October (backend services/profile/achievements.py `achievements_view`):
 * the live catalog's nine Activity badges, names, descriptions, rarities and
 * XP verbatim from db/migrations/20260731194102_achievement_catalog.sql, two
 * earned, the rest with the progress the backend works out from each
 * badge's trigger (none for Early Bird, a pass/fail hour).
 *
 * The numbers agree with the rest of the rail: six days of study in a row
 * (./daily, the dashboard's streak), so On Fire stands at 6 of 7; Quick
 * Draw (100 cards reviewed) was earned on Tuesday's run of 40 cards.
 */
import type { Achievement, UserAchievement } from '@/lib/types';
import { at } from './semester';

type Progress = { current: number; target: number } | null;

const badge = (sort_order: number, slug: string, name: string, description: string, rarity: Achievement['rarity'], xp_reward: number, progress: Progress = null): Achievement => ({
  id: `sample-ach-${slug}`,
  name,
  slug,
  description,
  icon: null,
  category: 'activity',
  rarity,
  is_secret: false,
  progress,
  xp_reward,
  icon_url: null,
  sort_order,
  status: 'live',
});

const STREAK = 6;

export const ACTIVITY_BADGES: readonly Achievement[] = [
  badge(0, 'first-steps', 'First Steps', 'Complete your first study session, the moment an idea takes root.', 'common', 20),
  badge(1, 'flash', 'Quick Draw', 'Review 100 flashcards. Recall gets sharper every pass.', 'common', 30),
  badge(2, 'early-bird', 'Early Bird', 'Finish a study session before 7am.', 'uncommon', 60),
  badge(3, 'night-owl', 'Night Owl', 'Wrap a study session after midnight.', 'uncommon', 60, { current: 0, target: 1 }),
  badge(4, 'on-fire', 'On Fire', 'Reach a 7-day study streak.', 'rare', 120, { current: STREAK, target: 7 }),
  badge(5, 'deep-focus', 'Deep Focus', 'Study for two straight hours in a single session.', 'rare', 120, { current: 34, target: 120 }),
  badge(6, 'quiz-master', 'Quiz Master', 'Complete 100 adaptive quizzes.', 'epic', 250, { current: 14, target: 100 }),
  badge(7, 'marathon', 'Evergreen', 'Hold a 30-day study streak. Growth that never drops its leaves.', 'epic', 300, { current: STREAK, target: 30 }),
  badge(8, 'wildfire', 'Wildfire', 'Keep a 60-day streak alive, a blaze that spreads across the calendar.', 'legendary', 400, { current: STREAK, target: 60 }),
];

const earned = (slug: string, earned_at: string): [string, UserAchievement] => {
  const achievement = ACTIVITY_BADGES.find((a) => a.slug === slug)!;
  return [achievement.id, { achievement: { ...achievement, progress: null }, earned_at, is_featured: false }];
};

/** The two the sample student has, by badge id. */
export const EARNED = new Map<string, UserAchievement>([
  earned('first-steps', at(3, 19, 40, 9)),
  earned('flash', at(13, 21, 5)),
]);
