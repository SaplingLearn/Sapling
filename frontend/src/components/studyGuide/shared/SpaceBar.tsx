import type { SectionBar as CardBar } from "@/lib/studyGuide/types";

/** What the bar draws: a section's title, tier and room. A planned outline's
 *  sections have no read state yet, so `read` is not needed here. */
type SectionBar = Pick<CardBar, "title" | "tier" | "weight">;

import s from "./SpaceBar.module.css";
import { TierSwatch } from "./TierMarks";
import { tierFill, tierLabel, tierText } from "./tiers";

/** The section that gets the most room, or null for a guide with none. */
export function widestBar(bars: SectionBar[]): SectionBar | null {
  return bars.reduce<SectionBar | null>(
    (widest, bar) => (widest && widest.weight >= bar.weight ? widest : bar),
    null,
  );
}

function describe(bars: SectionBar[]): string {
  const parts = bars.map(bar => `${bar.title} ${bar.weight}%, ${tierLabel(bar.tier)}`);
  return `Share of the guide per section: ${parts.join("; ")}`;
}

/** How a guide spends its space: one segment per section, coloured by mastery.
 *  `label`: what the bar says when it is not a guide's (a flashcard set's). */
export function SpaceBar({ bars, legend = false, label }: { bars: SectionBar[]; legend?: boolean; label?: string }) {
  if (bars.length === 0) return null;
  return (
    <div className={s.wrap} data-testid="guide-space-bar">
      <div className={s.bar} role="img" aria-label={label ?? describe(bars)}>
        {bars.map((bar, i) => (
          <span
            key={`${i}-${bar.title}`}
            className={s.segment}
            style={{ flexGrow: Math.max(bar.weight, 1), background: tierFill(bar.tier) }}
          />
        ))}
      </div>
      {legend && (
        <ul className={s.legend}>
          {bars.map((bar, i) => (
            <li key={`${i}-${bar.title}`} style={{ color: tierText(bar.tier) }}>
              <TierSwatch tier={bar.tier} />
              {bar.title} · {tierLabel(bar.tier)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
