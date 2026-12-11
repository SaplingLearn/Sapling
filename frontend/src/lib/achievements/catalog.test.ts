import { describe, expect, it } from "vitest";
import type { Achievement, UserAchievement } from "@/lib/types";
import { buildBadges, closest, matchesQuery, matchesShow, sortBadges } from "./catalog";
import { toastCopy } from "@/components/achievements/AchievementToasts";

function ach(id: string, over: Partial<Achievement> = {}): Achievement {
  return {
    id, name: id, slug: id, description: `How to earn ${id}.`, icon: null, category: "habits",
    rarity: "common", is_secret: false, xp_reward: 20, icon_url: null, sort_order: 0, status: "live",
    track: null, tier: null, lore: null, hint: null, is_limited: false, ...over,
  };
}
const got = (a: Achievement, at = "2026-11-01T00:00:00Z", featured = false): UserAchievement =>
  ({ achievement: a, earned_at: at, is_featured: featured });

const kindling = ach("k", { name: "Kindling", track: "streak", tier: 1, sort_order: 0 });
const onFire = ach("o", { name: "On Fire", track: "streak", tier: 2, rarity: "uncommon", sort_order: 1 });
const bonfire = ach("b", { name: "Bonfire", track: "streak", tier: 3, rarity: "rare", sort_order: 2, progress: { current: 12, target: 30 } });
const owl = ach("owl", { name: "Night Owl", track: "night-owl", tier: 1, rarity: "uncommon", sort_order: 3 });
const grass = ach("g", { name: "Secret Achievement", track: null, slug: "touch-grass", is_secret: true, hint: "Step away.", sort_order: 4, category: "rare" });
const custom = ach("c", { name: "Admin made", slug: "admin-made", sort_order: 5, category: "activity" as never });

describe("buildBadges", () => {
  const badges = buildBadges([got(kindling), got(onFire, "2026-11-20T00:00:00Z", true)], [bonfire, owl, grass, custom]);
  const streak = badges.find((b) => b.key === "streak")!;

  it("groups a track's tiers into one badge, in tier order", () => {
    expect(badges.map((b) => b.key)).toEqual(["streak", "night-owl", "touch-grass", "admin-made"]);
    expect(streak.tiers.map((t) => t.name)).toEqual(["Kindling", "On Fire", "Bonfire"]);
  });

  it("knows the top tier, the next one and the progress toward it", () => {
    expect(streak.n).toBe(2);
    expect(streak.top?.name).toBe("On Fire");
    expect(streak.next?.name).toBe("Bonfire");
    expect(streak.pct).toBe(40);
    expect(streak.rarity).toBe("uncommon");
    expect(streak.earnedAt).toBe("2026-11-20T00:00:00Z");
    expect(streak.featuredId).toBe("o");
  });

  it("hides a secret until it is found, and reads an old category as its new one", () => {
    const secret = badges.find((b) => b.key === "touch-grass")!;
    expect(secret.hidden).toBe(true);
    expect(secret.name).toBe("???");
    expect(secret.art).toBe("secret");
    expect(badges.find((b) => b.key === "admin-made")!.category).toBe("habits");
  });

  it("filters, searches and sorts", () => {
    expect(badges.filter((b) => matchesShow(b, "earned")).map((b) => b.key)).toEqual(["streak"]);
    expect(badges.filter((b) => matchesShow(b, "locked")).map((b) => b.key)).toEqual(["night-owl", "touch-grass", "admin-made"]);
    expect(badges.filter((b) => matchesQuery(b, "bonfire")).map((b) => b.key)).toEqual(["streak"]);
    // A secret is found by its hint, never by what it is.
    expect(badges.filter((b) => matchesQuery(b, "grass"))).toEqual([]);
    expect(badges.filter((b) => matchesQuery(b, "step away")).map((b) => b.key)).toEqual(["touch-grass"]);
    expect(sortBadges(badges, "rarest")[0].key).toBe("streak");
    expect(closest(badges).map((b) => b.key)).toEqual(["streak"]);
  });
});

describe("toastCopy", () => {
  it("says tier up for a higher tier, and badge earned for a first", () => {
    const [streak] = buildBadges([got(kindling), got(onFire)], [bonfire]);
    expect(toastCopy(streak, "o").kicker).toBe("Tier up · 2 of 3");
    expect(toastCopy(streak, "o").pips).toEqual(["common", "uncommon", null]);
    expect(toastCopy(streak, "k").kicker).toBe("Badge earned");
  });

  it("says secret found for a secret", () => {
    const found = ach("g", { name: "Touch Grass", track: "touch-grass", is_secret: true });
    const [b] = buildBadges([got(found)], []);
    expect(toastCopy(b, "g").kicker).toBe("Secret found");
    expect(toastCopy(b, "g").pips).toBeNull();
  });
});
