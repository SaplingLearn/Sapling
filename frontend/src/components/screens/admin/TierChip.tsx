import React from "react";
import { Chip } from "@/components/ui/Chip";
import type { AiTierSlug } from "@/lib/aiPlanTypes";
import { tierFallbackName } from "@/lib/aiPlanFormat";

/** A student's AI plan tier as a chip: Free plain, a paid tier in the accent.
 *  `name` is the tier's name as the admins set it; the built-in name stands
 *  in when the reply carries none. Admin → Users and Admin → Plans. */
export function TierChip({ tier, name }: { tier: AiTierSlug; name?: string | null }) {
  return <Chip variant={tier === "free" ? "neutral" : "accent"}>{name || tierFallbackName(tier)}</Chip>;
}
