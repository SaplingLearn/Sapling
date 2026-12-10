// The tiny per-concept level squares in a session row (board 9's "Your plan").
// Colour is not their only channel: the row is an image named by its counts
// ("2 Developing, 1 Not started"), which is also its tooltip.
import { cn } from "@/lib/cn";
import { LEVEL_WORDS, type SkillLevel } from "@/lib/levels";
import { levelFill } from "./levels";

const ORDER: readonly SkillLevel[] = ["profic", "develop", "novice", "not_started"];

/** "2 Developing, 1 Not started": each level present, highest first. */
export function levelDotsLabel(levels: readonly SkillLevel[]): string {
  return ORDER.map((l) => [l, levels.filter((x) => x === l).length] as const)
    .filter(([, n]) => n > 0).map(([l, n]) => `${n} ${LEVEL_WORDS[l]}`).join(", ");
}

export function LevelDots({ levels, className }: { levels: readonly SkillLevel[]; className?: string }) {
  if (levels.length === 0) return null;
  const label = levelDotsLabel(levels);
  return (
    <span role="img" aria-label={label} title={label} data-testid="plan-level-dots" className={cn("inline-flex shrink-0 gap-0.75", className)}>
      {levels.map((level, i) => (
        <span key={i} data-level={level} className="size-1.75 rounded-[--spacing(0.5)]" style={{ background: levelFill(level) }} />
      ))}
    </span>
  );
}
