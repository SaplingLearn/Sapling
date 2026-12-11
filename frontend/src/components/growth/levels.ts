import type { RarityTier } from "@/lib/types";

// Disc palettes (the achievements redesign board): band = outer ring, gl/gd =
// the face's radial gradient stops, br = the inner ring. The faces are pale
// paper tints so the squirrel art reads on every rarity; rarity shows on the
// band and the ring.
export const RARITY_DISC: Record<RarityTier, { band: string; gl: string; gd: string; br: string }> = {
  common:    { band: "#c9c6bd", gl: "#f6f4ee", gd: "#e6e2d8", br: "#807b6d" },
  uncommon:  { band: "#a7c49a", gl: "#f1f6ea", gd: "#dbe8cf", br: "#4f7757" },
  rare:      { band: "#9ad3d8", gl: "#eef8f8", gd: "#d3ecee", br: "#3f8f98" },
  epic:      { band: "#cdb9f6", gl: "#f4f0fc", gd: "#e3daf8", br: "#8059d6" },
  legendary: { band: "#eed79c", gl: "#fdf7e6", gd: "#f5e6bd", br: "#b4934a" },
};

export const LOCKED_DISC = { band: "#eceae4", gl: "#ffffff", gd: "#f1efe9", br: "#c9c5b8" };

/** The disc's colours as CSS variables, for a runtime `style` (they come from
 *  data, the badge's rarity). */
export function discVars(rarity: RarityTier, locked: boolean): Record<string, string> {
  const d = discFor(rarity, locked);
  return { "--band": d.band, "--gl": d.gl, "--gd": d.gd, "--br": d.br };
}

export function discFor(rarity: RarityTier, locked: boolean) {
  if (locked) return LOCKED_DISC;
  return RARITY_DISC[rarity] ?? RARITY_DISC.common;
}

export const STAGE_SLUGS = [
  "bare", "soil", "seed", "sprout", "seedling",
  "sapling", "young", "branch", "bloom", "fruit", "old",
] as const;

export function stageAssetPath(slug: string): string {
  return `/growth/${slug}.svg`;
}
