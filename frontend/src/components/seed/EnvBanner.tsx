"use client";
import React from "react";
import { cn } from "@/lib/cn";

export type EnvTone = "production" | "staging" | "local";

/** production / prod, staging, and everything else (local, test, preview). */
export function envTone(env: string | null | undefined): EnvTone {
  const e = (env ?? "").toLowerCase();
  if (e === "production" || e === "prod") return "production";
  if (e === "staging") return "staging";
  return "local";
}

export const isProduction = (env: string | null | undefined) => Boolean(env) && envTone(env) === "production";

/**
 * Three tones a glance tells apart (the old staging peach sat next to
 * production's red): production is a solid error fill with white text,
 * staging the info blue, local the accent green. Each text colour is AA on
 * its own ground (tokens.css).
 */
const TONE: Record<EnvTone, { frame: string; badge: string }> = {
  production: { frame: "border-err bg-err text-text-on-fill", badge: "bg-bg-panel text-err" },
  staging: { frame: "border-info bg-info-soft text-info", badge: "bg-info text-text-on-fill" },
  local: { frame: "border-accent-border bg-accent-soft text-accent", badge: "bg-accent text-accent-fg" },
};

export interface EnvBannerProps {
  env: string;
  /** "Environment", "Writes to". */
  label?: string;
  /** Overrides the per-tone sentence. */
  message?: string;
  testid?: string;
  badgeTestid?: string;
  className?: string;
}

/**
 * Which database an action writes to, leading the admin's account tools.
 * The env name is a badge in the tone's strongest colour; the sentence says
 * what that means.
 */
export function EnvBanner({ env, label = "Environment", message, testid, badgeTestid, className }: EnvBannerProps) {
  const tone = envTone(env);
  const text = message ?? (tone === "production"
    ? "Live student data. Every action here writes to the production database."
    : `Actions here write to the ${env} database.`);
  return (
    <div
      data-testid={testid}
      data-env={env}
      data-tone={tone}
      className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border px-3.5 py-2.5", TONE[tone].frame, className)}
    >
      <span className="text-sm font-semibold">{label}</span>
      <strong
        data-testid={badgeTestid}
        className={cn("font-sans text-sm font-bold tracking-[0.06em] rounded-xs px-1.5 py-0.5", TONE[tone].badge)}
      >
        {env.toUpperCase()}
      </strong>
      <span className="text-sm basis-full sm:basis-auto">{text}</span>
    </div>
  );
}
