"use client";
import React from "react";
import type { RarityTier } from "@/lib/types";
import { artUrl } from "@/lib/achievements/catalog";
import { discFor } from "./levels";

/**
 * A badge: the rarity disc with the badge's art inside it.
 *
 * The art is the badge's drawing in /public/achievements/badges (`art`, the
 * badge's track), else an icon an admin uploaded (`iconUrl`), else its emoji,
 * else a star. A locked badge greys the disc and fades the art.
 */
export function BadgeArt({
  art, slug, rarity, locked, iconUrl, emoji, size = 80, blank = false,
}: {
  /** The badge's track: the name of its drawing. */
  art?: string | null;
  /** Kept for callers that only know the slug: tried as the drawing's name. */
  slug?: string;
  rarity: RarityTier;
  locked: boolean;
  iconUrl?: string | null;
  emoji?: string | null;
  size?: number;
  /** The disc alone, nothing inside (the key's rarity swatches). */
  blank?: boolean;
}) {
  const d = discFor(rarity, locked);
  const id = React.useId().replace(/:/g, "");
  const drawn = artUrl(art) ?? artUrl(slug);
  const href = drawn ?? iconUrl ?? null;
  const fade = locked ? { filter: "grayscale(1) opacity(0.42)" } : undefined;

  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="block overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id={`bg-${id}`} cx="40%" cy="30%" r="72%">
          <stop offset="0%" stopColor={d.gl} />
          <stop offset="100%" stopColor={d.gd} />
        </radialGradient>
        <clipPath id={`clip-${id}`}><circle cx="32" cy="32" r="23.2" /></clipPath>
      </defs>
      <circle cx="32" cy="33.5" r="30.5" fill="rgba(25,37,11,0.14)" />
      <circle cx="32" cy="32" r="30.5" fill={d.band} stroke="rgba(0,0,0,0.05)" strokeWidth="0.8" />
      <circle cx="32" cy="32" r="23.2" fill={`url(#bg-${id})`} stroke={d.br} strokeWidth="2.6" />
      {blank ? null : href ? (
        <image
          href={href} x={drawn ? 10.1 : 17} y={drawn ? 10.1 : 17} width={drawn ? 43.8 : 30} height={drawn ? 43.8 : 30}
          clipPath={drawn ? undefined : `url(#clip-${id})`} preserveAspectRatio="xMidYMid meet"
          data-art={drawn ? (artUrl(art) ? art : slug) : undefined}
          style={fade}
        />
      ) : (
        <text x="32" y="39" textAnchor="middle" fontSize="20" style={fade}>
          {emoji || "★"}
        </text>
      )}
    </svg>
  );
}
