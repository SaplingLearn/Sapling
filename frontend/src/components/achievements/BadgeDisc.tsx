"use client";
import React from "react";
import { BadgeArt } from "@/components/growth/BadgeArt";
import { discVars } from "@/components/growth/levels";
import type { RarityTier } from "@/lib/types";
import { cn } from "@/lib/cn";
import fx from "./badgeFx.module.css";

/**
 * A badge disc with its moments: `celebrate` stamps it in with a shine across
 * the face and a burst of leaves (a badge just earned, opened for the first
 * time); `halo` pulses a soft glow (a tile that is new).
 */
export function BadgeDisc({
  art, rarity, locked, size, iconUrl, emoji, celebrate = false, halo = false, className,
}: {
  art: string | null;
  rarity: RarityTier;
  locked: boolean;
  size: number;
  iconUrl?: string | null;
  emoji?: string | null;
  celebrate?: boolean;
  halo?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(fx.disc, celebrate && fx.stamp, halo && fx.halo, className)}
      style={discVars(rarity, locked) as React.CSSProperties}
    >
      <BadgeArt art={art} rarity={rarity} locked={locked} iconUrl={iconUrl} emoji={emoji} size={size} />
      {celebrate && <i className={fx.shine} aria-hidden="true" />}
      {celebrate && <Burst />}
    </span>
  );
}

export function Burst({ className }: { className?: string }) {
  return (
    <span className={cn(fx.burst, className)} aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => <i key={i} />)}
    </span>
  );
}
