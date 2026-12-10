// How the AI-plan screens say limits and shares (Admin → Plans, the AI usage
// dialog, Settings → AI plan). Pure: no React. Dollars are lib/money's
// `fmtUsd`; reset times are lib/resetTime's `formatResetAt`.

import type { AiLimitMode, AiTierSlug } from "@/lib/aiPlanTypes";
import { fmtUsd } from "@/lib/money";
import { sentenceCase } from "@/lib/sentenceCase";

export const TIER_ORDER: readonly AiTierSlug[] = ["free", "plus", "pro"];

const TIER_FALLBACK_NAMES: Record<AiTierSlug, string> = { free: "Free", plus: "Plus", pro: "Pro" };

/** A tier's display name when no tier list has loaded. */
export const tierFallbackName = (slug: string | undefined | null): string =>
  TIER_FALLBACK_NAMES[(slug ?? "free") as AiTierSlug] ?? "Free";

/** A daily limit as a person reads it: "$2.00 a day", "No limit", "AI off". */
export function formatLimit(limit: number | null | undefined): string {
  if (limit === null || limit === undefined) return "No limit";
  if (limit <= 0) return "AI off";
  return `${fmtUsd(limit)} a day`;
}

/** Share of a limit used, 0..1, or null when there is no limit. A $0 limit
 *  counts as fully used. */
export function usedShare(used: number, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined) return null;
  if (limit <= 0) return 1;
  return Math.min(Math.max(used / limit, 0), 1);
}

/** "62%" (whole percent; anything spent but under 1% reads "<1%"). */
export function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/** Admin wording for where a student's limit comes from. */
export function limitModeLabel(mode: AiLimitMode | undefined): string {
  if (mode === "custom") return "Custom limit";
  if (mode === "unlimited") return "No limit";
  return "Tier limit";
}

/** A dollar amount typed by an admin: null when blank or not a number >= 0. */
export function parseUsdInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The analytics feature key as a label: "chat_tutor" → "Chat tutor". */
export function featureLabel(key: string): string {
  return sentenceCase(key.replace(/[_-]+/g, " ").trim()) || "Other";
}
