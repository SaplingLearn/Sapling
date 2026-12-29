import React from "react";

const PATHS = {
  back: ["M10 3.5L5.5 8l4.5 4.5"],
  pages: ["M2.5 2.5h11v11h-11z", "M6.5 2.5v11"],
  zoomIn: ["M8 3.5v9M3.5 8h9"],
  zoomOut: ["M3.5 8h9"],
  find: ["M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M10.6 10.6L14 14"],
  download: ["M8 2.5V10M5 7l3 3 3-3M3 13.5h10"],
  chevron: ["M4.5 6.5L8 10l3.5-3.5"],
  up: ["M4.5 9.5L8 6l3.5 3.5"],
  close: ["M4 4l8 8M12 4l-8 8"],
  check: ["M3.5 8.5l3 3 6-7"],
};

export function Glyph({ of, size = 16 }: { of: keyof typeof PATHS; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {PATHS[of].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
