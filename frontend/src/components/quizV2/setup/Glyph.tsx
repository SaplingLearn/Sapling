import React from "react";

/** One of the handoff's stroked 24x24 glyphs (`icons.ts`); the spark is the
 *  one drawn solid. A key with no path draws nothing rather than a wrong one. */
export function Glyph({
  d,
  className,
  filled = false,
  size = 18,
}: {
  d?: string;
  className?: string;
  filled?: boolean;
  size?: number;
}) {
  if (!d) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}
