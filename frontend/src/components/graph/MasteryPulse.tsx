import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

export function MasteryPulse({ radius, delta }: { radius: number; delta: number }) {
  const reduced = usePrefersReducedMotion();
  const color = delta > 0 ? "var(--accent)" : "var(--err)";
  return (
    <circle data-testid="graph-mastery-pulse" data-direction={delta > 0 ? "increase" : "decrease"}
      r={radius + 5} fill={color} fillOpacity={0.14} stroke={color} strokeWidth={2} pointerEvents="none">
      {!reduced && (
        <>
          <animate attributeName="r" values={`${radius + 4};${radius + 16}`} dur="1.25s" fill="freeze" />
          <animate attributeName="opacity" values="1;0" dur="1.25s" fill="freeze" />
        </>
      )}
    </circle>
  );
}
