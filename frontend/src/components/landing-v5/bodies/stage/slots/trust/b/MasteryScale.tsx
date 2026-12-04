/**
 * The mastery row's one drawing: the 0-100 line cut where each tier begins
 * (lib/landing/slots/trust-b MASTERY_CUTS, pinned to the app's tierFor), each
 * stretch in the graph's own mastery colour, a tick under each cut. The
 * figure above it says the numbers in words, so the drawing is decoration
 * (aria-hidden); the colours are the app's palette, passed at runtime.
 */
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { MASTERY_CUTS } from '@/lib/landing/slots/trust-b/specs';

const stretches = MASTERY_CUTS.map((cut, i) => ({
  tier: cut.tier,
  from: cut.from,
  width: (MASTERY_CUTS[i + 1]?.from ?? 100) - cut.from,
}));

export function MasteryScale() {
  return (
    <div aria-hidden data-testid="spec-mastery-scale" className="mt-2 w-full max-w-[320px]">
      <div className="flex h-2 gap-0.5">
        {stretches.map((s) => (
          <span
            key={s.tier}
            data-tier={s.tier}
            className="block h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${s.width}%`, backgroundColor: MASTERY_PALETTE[s.tier] }}
          />
        ))}
      </div>
      <div className="relative mt-1.5 h-4 font-sans text-sm tabular-nums text-moss-700">
        {stretches.slice(1).map((s) => (
          <span key={s.tier} className="absolute top-0 -translate-x-1/2" style={{ left: `${s.from}%` }}>
            {s.from}
          </span>
        ))}
      </div>
    </div>
  );
}
