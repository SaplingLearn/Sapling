"use client";
import React from "react";
import { useSearchParams } from "next/navigation";
import { TopBar } from "../TopBar";
import { AchievementsHeroSkeleton, AchievementsSkeleton } from "./achievements/AchievementsSkeleton";
import { useToast } from "../ToastProvider";
import { useUser } from "@/context/UserContext";
import { setFeaturedAchievements } from "@/lib/api";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { GamificationMe, UserAchievement } from "@/lib/types";
import { buildBadges, closest } from "@/lib/achievements/catalog";
import { clearPing, markSeen, useUnseen } from "@/lib/achievements/unseen";
import { humanizeError } from "@/lib/errorMessage";
import { AchievementsHero } from "./achievements/AchievementsHero";
import { Shelf, SHELF_SIZE } from "./achievements/Shelf";
import { AllBadges } from "./achievements/AllBadges";
import s from "./achievements/achievements.module.css";

/**
 * Achievements: the growth stage and level, the badges nearest to earned,
 * the shelf of five shown on the profile, and every badge by category.
 * Badges are tracks that level up through tiers (lib/achievements/catalog.ts).
 */
export function Achievements() {
  const { userId, userReady } = useUser();
  const u = userReady && userId ? userId : null;
  const achievementsRead = useRead(u ? reads.achievements(u) : null);
  const meRead = useRead(u ? reads.gamificationMe(u) : null);
  const me: GamificationMe | null = meRead.data ?? null;
  const meSettled = meRead.data !== undefined || meRead.error !== undefined;
  const loading = achievementsRead.data === undefined && achievementsRead.error === undefined;
  const earned = React.useMemo<UserAchievement[]>(() => achievementsRead.data?.earned ?? [], [achievementsRead.data]);
  const available = React.useMemo(() => achievementsRead.data?.available ?? [], [achievementsRead.data]);
  const badges = React.useMemo(() => buildBadges(earned, available), [earned, available]);
  const earnedById = React.useMemo(() => new Map(earned.map((e) => [e.achievement.id, e])), [earned]);
  const badgeOf = React.useCallback(
    (id: string) => badges.find((b) => b.tiers.some((t) => t.id === id)),
    [badges],
  );

  const unseen = useUnseen();
  const unseenSet = React.useMemo(() => new Set(unseen.ids), [unseen.ids]);
  // Opening Achievements is seeing that something is new: the sidebar stops
  // pinging. Each new tile keeps its dot until it is opened.
  React.useEffect(() => { clearPing(); }, [unseen.ping]);

  // Refetch on window focus to pick up badges earned in another tab.
  const { reload } = achievementsRead;
  React.useEffect(() => {
    const onFocus = () => { void reload(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  const shelf = useShelf(userId, earned);

  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const [celebrateKey, setCelebrateKey] = React.useState<string | null>(null);
  const open = React.useCallback((key: string) => {
    if (openKey === key) { setOpenKey(null); return; }
    const badge = badges.find((b) => b.key === key);
    const fresh = badge ? badge.tiers.filter((t) => unseenSet.has(t.id) && badge.earned[badge.tiers.indexOf(t)]) : [];
    setCelebrateKey(fresh.length ? key : null);
    fresh.forEach((t) => markSeen(t.id));
    setOpenKey(key);
    window.requestAnimationFrame(() => {
      document.querySelector(`[data-testid="achievements-badge-${CSS.escape(key)}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }, [badges, openKey, unseenSet]);

  // An unlock toast links here with ?badge=<key>: open it once it has loaded.
  const params = useSearchParams();
  const wanted = params?.get("badge") ?? null;
  const handled = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!wanted || handled.current === wanted || !badges.some((b) => b.key === wanted)) return;
    handled.current = wanted;
    open(wanted);
  }, [wanted, badges, open]);

  return (
    <div>
      <TopBar title="Achievements" />
      {loading ? <AchievementsSkeleton /> : (
        <div className={s.page}>
          {!me && !meSettled && <AchievementsHeroSkeleton />}
          {me && (
            <AchievementsHero me={me} cheer={unseen.ids.length > 0} closest={closest(badges)} onOpen={open} />
          )}

          <section className={s.section} aria-labelledby="shelf-title">
            <div className={s.sectionHead}>
              <h2 id="shelf-title" className={s.sectionTitle}>Your shelf</h2>
              <span className="text-sm text-text-muted">On your profile · drag to arrange</span>
            </div>
            <Shelf ids={shelf.ids} byId={earnedById} badgeOf={badgeOf} onChange={shelf.commit} onOpen={open} />
          </section>

          <AllBadges
            badges={badges}
            openKey={openKey}
            celebrateKey={celebrateKey}
            unseen={unseenSet}
            shelfIds={shelf.ids}
            onOpen={open}
            onClose={() => setOpenKey(null)}
            onShelf={shelf.commit}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The shelf (the profile showcase, #767): the server's list until the
 * student edits it, then their edit, so a focus reload answering with the
 * list from before a save landed never clobbers it. Each save sends the whole
 * list; a failed save rolls back to the last one the server confirmed, unless
 * a newer edit has superseded it.
 */
function useShelf(userId: string | null | undefined, earned: UserAchievement[]) {
  const toast = useToast();
  const server = React.useMemo(() => earned.filter((e) => e.is_featured).map((e) => e.achievement.id), [earned]);
  const [edit, setEdit] = React.useState<string[] | null>(null);
  const ids = edit ?? server;
  const saved = React.useRef<string[] | null>(null);
  const editSeq = React.useRef(0);
  const savedSeq = React.useRef(0);

  const commit = React.useCallback(async (next: string[]) => {
    if (!userId) return;
    const list = next.slice(0, SHELF_SIZE);
    const seq = ++editSeq.current;
    setEdit(list);
    try {
      await setFeaturedAchievements(userId, list);
      if (seq > savedSeq.current) {
        savedSeq.current = seq;
        saved.current = list;
      }
    } catch (err) {
      if (seq === editSeq.current) {
        setEdit(saved.current);
        toast.error(humanizeError(err, "Couldn't save your shelf. Try again."));
      }
    }
  }, [userId, toast]);

  return { ids, commit: (next: string[]) => { void commit(next); } };
}
