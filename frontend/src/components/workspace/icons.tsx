import React from "react";

const PATHS = {
  library: ["M3 3v10M6 3v10M8.8 3.6l3.4 9.6"],
  original: ["M4 2h5.5L12.5 5v9H4z", "M9.5 2v3h3"],
  notes: ["M10.8 2.7l2.5 2.5-7.6 7.6-3.2.7.7-3.2z"],
  plus: ["M8 3.5v9M3.5 8h9"],
  grip: ["M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01"],
  clock: ["M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z", "M8 5v3.2l2.2 1.3"],
  close: ["M4.5 4.5l7 7M11.5 4.5l-7 7"],
};

export function Glyph({ of, size = 14 }: { of: keyof typeof PATHS; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" className="shrink-0"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {PATHS[of].map(d => <path key={d} d={d} />)}
    </svg>
  );
}
