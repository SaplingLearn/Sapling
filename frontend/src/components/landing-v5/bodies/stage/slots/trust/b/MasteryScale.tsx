/**
 * The mastery row's one drawing: the 0-100 line cut where each tier begins
 * (lib/landing/slots/trust-b MASTERY_CUTS, pinned to the app's tierFor),
 * each stretch in the graph's own mastery colour, read left to right as the
 * figure above it names them (struggling, learning, mastered, after a short
 * grey unexplored start). The ends and cuts are numbered under it. One
 * image with its words in the label; the palette is passed at runtime.
 */
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { MASTERY_CUTS, MASTERY_SCALE_LABEL } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';

const stretches = MASTERY_CUTS.map((cut, i) => ({
  tier: cut.tier,
  width: (MASTERY_CUTS[i + 1]?.from ?? 100) - cut.from,
}));

/** The numbers under the line: both ends and every cut. */
const TICKS = [...MASTERY_CUTS.map((c) => c.from), 100];

const tickPlace = (at: number) => (at === 0 ? 'translate-x-0' : at === 100 ? '-translate-x-full' : '-translate-x-1/2');

export function MasteryScale() {
  return (
    <div role="img" aria-label={MASTERY_SCALE_LABEL} data-testid="spec-mastery-scale" className="mt-1 w-full max-w-[360px]">
      <div className="flex h-2.5 gap-0.5">
        {stretches.map((s) => (
          <span
            key={s.tier}
            data-tier={s.tier}
            className="block h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${s.width}%`, backgroundColor: MASTERY_PALETTE[s.tier] }}
          />
        ))}
      </div>
      <div aria-hidden className="relative mt-2 h-4 font-sans text-sm leading-none tabular-nums text-moss-700">
        {TICKS.map((at) => (
          <span key={at} className={cn('absolute top-0', tickPlace(at))} style={{ left: `${at}%` }}>
            {at}
          </span>
        ))}
      </div>
    </div>
  );
}
