import { nodeBlobPath } from "@/lib/graph/blobShape";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

const ringScale = (radius: number, padding: number) => ((radius + padding) / (radius + 8)).toFixed(3);

export function GraphNodeHighlight({
  id, radius, color, organic, wobble, once,
}: {
  id: string;
  radius: number;
  color: string;
  organic: boolean;
  wobble: ReturnType<typeof import("@/lib/graph/blobShape").wobbleFor>;
  once: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const canAnimate = !once || !reducedMotion;
  const repeatCount = once ? "1" : "indefinite";
  return organic ? (
    <path data-testid="graph-node-highlight" d={nodeBlobPath(id, radius + 8, wobble)}
      fill="none" stroke={color} strokeWidth={2} opacity={0.7}>
      {canAnimate && (
        <>
          <animateTransform attributeName="transform" type="scale"
            values={`${ringScale(radius, 5)};${ringScale(radius, 11)};${ringScale(radius, 5)}`}
            dur="2.4s" repeatCount={repeatCount} />
          <animate attributeName="opacity" values="0.7;0.4;0.7" dur="2.4s" repeatCount={repeatCount} />
        </>
      )}
    </path>
  ) : (
    <circle data-testid="graph-node-highlight" cx={0} cy={0} r={radius + 7}
      fill="none" stroke={color} strokeWidth={2} opacity={0.7}>
      {canAnimate && (
        <animate attributeName="r" values={`${radius + 5};${radius + 11};${radius + 5}`}
          dur="2.4s" repeatCount={repeatCount} />
      )}
    </circle>
  );
}
