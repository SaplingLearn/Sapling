import type { Achievement, AchievementCategory, AchievementProgress, RarityTier, UserAchievement } from "@/lib/types";

/** The six categories, in the order the page lists them. */
export const CATEGORIES: { id: AchievementCategory; label: string; blurb: string }[] = [
  { id: "habits", label: "Habits", blurb: "Showing up: streaks, sessions and the daily goal." },
  { id: "practice", label: "Practice", blurb: "Quizzes, flashcards, study guides and time with Clov." },
  { id: "mastery", label: "Mastery", blurb: "The knowledge graph, growth stages and grades." },
  { id: "toolkit", label: "Toolkit", blurb: "Library, Notetaker, Calendar, Course Planner and Grades." },
  { id: "community", label: "Community", blurb: "Friends, study rooms and room leaderboards." },
  { id: "rare", label: "Rare finds", blurb: "Founders, seasonal badges and secrets." },
];

export const CAT_META = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<
  AchievementCategory,
  { id: AchievementCategory; label: string; blurb: string }
>;

/** A category from before the redesign, read as its nearest new one (the
 *  migration moves every row; this only covers a stale cached read). */
const LEGACY_CATEGORY: Record<string, AchievementCategory> = {
  activity: "habits", social: "community", milestone: "mastery", special: "rare",
};

export function categoryOf(a: Pick<Achievement, "category">): AchievementCategory {
  return CAT_META[a.category] ? a.category : (LEGACY_CATEGORY[a.category] ?? "rare");
}

export const RARITY_ORDER: RarityTier[] = ["common", "uncommon", "rare", "epic", "legendary"];
export const RARITY_LABEL: Record<RarityTier, string> = {
  common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary",
};

/** Badges with drawn art in /public/achievements/badges, by track. */
export const BADGE_ART = new Set([
  "streak", "perfect-week", "early-bird", "night-owl", "deep-focus", "golden-hour", "second-wind",
  "quiz", "bullseye", "flashcards", "tutor", "field-guide",
  "concepts", "knowledge-web", "growth", "top-marks", "polymath",
  "library", "notes", "schedule", "planner", "number-cruncher",
  "friends", "study-circle", "helping-hand", "grovekeeper", "cross-pollinator", "top-seed",
  "methuselah", "bug-catcher", "finals-survivor", "sunday-scaries", "touch-grass", "secret",
]);

export function artUrl(key: string | null | undefined): string | null {
  return key && BADGE_ART.has(key) ? `/achievements/badges/${key}.svg` : null;
}

/** One badge: every tier of a track, with how far the student has got. */
export interface Badge {
  key: string;
  category: AchievementCategory;
  tiers: Achievement[];
  /** The student's earned row for each tier, aligned with `tiers`. */
  earned: (UserAchievement | undefined)[];
  /** Tiers earned. */
  n: number;
  /** The highest tier earned, and the next one to earn. */
  top: Achievement | null;
  next: Achievement | null;
  done: boolean;
  /** Earned something, or has progress towards the next tier. */
  started: boolean;
  /** A secret not yet found. */
  hidden: boolean;
  art: string | null;
  name: string;
  /** The rarity the disc shows: the top tier's, else the next one's. */
  rarity: RarityTier;
  progress: AchievementProgress | null;
  pct: number;
  earnedAt: string | null;
  featuredId: string | null;
  sortOrder: number;
  limited: boolean;
}

function earnedAtOf(rows: (UserAchievement | undefined)[]): string | null {
  return rows.reduce<string | null>((best, r) => (r && (!best || r.earned_at > best) ? r.earned_at : best), null);
}

/** Group the two lists the achievements read returns into badges. */
export function buildBadges(earned: UserAchievement[], available: Achievement[]): Badge[] {
  const byId = new Map(earned.map((u) => [u.achievement.id, u]));
  const groups = new Map<string, Achievement[]>();
  for (const a of [...earned.map((u) => u.achievement), ...available]) {
    const key = a.track || a.slug;
    const list = groups.get(key);
    if (list) list.push(a); else groups.set(key, [a]);
  }
  const badges: Badge[] = [];
  for (const [key, list] of groups) {
    const tiers = [...list].sort((x, y) => (x.tier ?? 1) - (y.tier ?? 1) || x.sort_order - y.sort_order);
    const rows = tiers.map((t) => byId.get(t.id));
    const n = rows.filter(Boolean).length;
    let topIdx = -1;
    rows.forEach((r, i) => { if (r) topIdx = i; });
    const top = topIdx >= 0 ? tiers[topIdx] : null;
    const next = tiers.find((_, i) => !rows[i]) ?? null;
    const progress = next?.progress ?? null;
    const pct = progress ? Math.min(100, Math.round((progress.current / Math.max(1, progress.target)) * 100)) : 0;
    const hidden = n === 0 && tiers.some((t) => t.is_secret);
    const shown = top ?? tiers[0];
    const featured = rows.find((r) => r?.is_featured);
    badges.push({
      key,
      category: categoryOf(shown),
      tiers,
      earned: rows,
      n,
      top,
      next,
      done: !next,
      started: n > 0 || (progress?.current ?? 0) > 0,
      hidden,
      art: hidden ? "secret" : key,
      name: hidden ? "???" : shown.name,
      rarity: (top ?? next ?? shown).rarity,
      progress,
      pct,
      earnedAt: earnedAtOf(rows),
      featuredId: featured ? featured.achievement.id : (top ? top.id : null),
      sortOrder: Math.min(...tiers.map((t) => t.sort_order)),
      limited: tiers.some((t) => t.is_limited),
    });
  }
  return badges.sort((a, b) => a.sortOrder - b.sortOrder);
}

export type ShowFilter = "all" | "earned" | "progress" | "locked";
export type SortKey = "earned" | "closest" | "rarest" | "newest";

export const SHOW_OPTIONS: { value: ShowFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "earned", label: "Earned" },
  { value: "progress", label: "In progress" },
  { value: "locked", label: "Not started" },
];

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "earned", label: "Earned first" },
  { value: "closest", label: "Closest to earning" },
  { value: "rarest", label: "Rarest first" },
  { value: "newest", label: "Newest first" },
];

export function matchesShow(b: Badge, show: ShowFilter): boolean {
  if (show === "earned") return b.n > 0;
  if (show === "progress") return !b.done && !b.hidden && b.started;
  if (show === "locked") return b.n === 0 && !b.started;
  return true;
}

export function matchesQuery(b: Badge, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const words = b.hidden
    ? [b.name, b.tiers[0].hint ?? ""]
    : [...b.tiers.flatMap((t) => [t.name, t.description ?? "", t.lore ?? ""]), CAT_META[b.category].label];
  return words.join(" ").toLowerCase().includes(q);
}

const rarityRank = (b: Badge) => RARITY_ORDER.indexOf(b.rarity);

export function sortBadges(list: Badge[], sort: SortKey): Badge[] {
  const out = [...list];
  if (sort === "closest") out.sort((a, b) => Number(a.done) - Number(b.done) || b.pct - a.pct || a.sortOrder - b.sortOrder);
  else if (sort === "rarest") out.sort((a, b) => rarityRank(b) - rarityRank(a) || a.sortOrder - b.sortOrder);
  else if (sort === "newest") out.sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? "") || a.sortOrder - b.sortOrder);
  else out.sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || a.sortOrder - b.sortOrder);
  return out;
}

/** The unearned badges nearest to done, for "Closest to earning". */
export function closest(badges: Badge[], count = 3): Badge[] {
  return badges
    .filter((b) => !b.done && !b.hidden && b.progress && b.pct > 0)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, count);
}

/** "Tier 2 of 5 · On Fire" style line for a tiered badge. */
export function tierLine(b: Badge): string | null {
  if (b.tiers.length < 2) return null;
  return `Tier ${Math.max(1, b.n)} of ${b.tiers.length}`;
}
