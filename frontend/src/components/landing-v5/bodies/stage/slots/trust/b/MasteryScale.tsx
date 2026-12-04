/**
 * The mastery row's drawing: the 0-100% line cut where each tier begins
 * (lib/landing/slots/trust-b MASTERY_CUTS, pinned to the app's tierFor),
 * each stretch in the graph's own mastery colour and named under it, with
 * the cut's percentage. Wide on purpose: it anchors its row. One image with
 * its words in the label; the palette is passed at runtime.
 */
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { MASTERY_CUTS, MASTERY_SCALE_LABEL } from '@/lib/landing/slots/trust-b/specs';

const stretches = MASTERY_CUTS.map((cut, i) => ({
  tier: cut.tier,
  from: cut.from,
  width: (MASTERY_CUTS[i + 1]?.from ?? 100) - cut.from,
}));

export function MasteryScale() {
  return (
    <div role="img" aria-label={MASTERY_SCALE_LABEL} data-testid="spec-mastery-scale" className="mt-3 w-full max-w-[560px]">
      <div className="flex h-3 gap-0.5">
        {stretches.map((s) => (
          <span
            key={s.tier}
            data-tier={s.tier}
            className="block h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${s.width}%`, backgroundColor: MASTERY_PALETTE[s.tier] }}
          />
        ))}
      </div>
      <div aria-hidden className="mt-2 flex gap-0.5 font-sans text-sm leading-[1.3] text-moss-700">
        {stretches.map((s) => (
          <span key={s.tier} className="flex min-w-0 flex-col" style={{ width: `${s.width}%` }}>
            <span className="tabular-nums">{s.from}%</span>
            {/* The first stretch is too narrow to name; the label says it. */}
            {s.from > 0 && <span className="truncate capitalize max-sm:hidden">{s.tier}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
