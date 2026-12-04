/**
 * One Graph Mode status icon: a rounded tile with a plant glyph, as drawn
 * beside a concept on the map and in the key, hover card and panels.
 */
import { STAGES, type Stage } from "@/lib/graphMode/status";

/** The tile as SVG, its top-left at (0, 0), `size` px square. */
export function TileGlyph({ stage, size = 20 }: { stage: Stage; size?: number }) {
  const t = STAGES[stage];
  const glyph = size * 0.7;
  const at = (size - glyph) / 2;
  return (
    <>
      <rect
        width={size}
        height={size}
        rx={size * 0.3}
        fill={t.bg}
        stroke={t.pale ? "var(--ink-300)" : "var(--ink-0)"}
        strokeWidth={1.25}
      />
      <path
        d={t.d}
        transform={`translate(${at} ${at}) scale(${glyph / 24})`}
        fill={t.fill ?? "none"}
        fillOpacity={t.fill ? 0.6 : undefined}
        stroke={t.fg}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

/** The tile on its own, for HTML layouts. */
export function StatusTile({ stage, size = 20, className }: { stage: Stage; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={className}>
      <TileGlyph stage={stage} size={size} />
    </svg>
  );
}
