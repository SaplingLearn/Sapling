/**
 * The New study guide dialog's line icons (the setup board's own): stroked
 * in the current colour, decorative, sized by the caller.
 */
const PATHS = {
  /** An open book: the Study guide tool. */
  guide: "M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z",
  exam: "M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M9 3v4M15 3v4",
  assignment: "M7 3h7l4 4v14H7zM14 3v4h4",
  course: "M5 4h4v16H5zM10 4h4v16h-4zM15.5 5l3.5-1 2 15.5-3.5 1z",
  check: "M5 12l5 5 9-10",
  play: "M8 5l11 7-11 7z",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
} as const;

export type GuideGlyphName = keyof typeof PATHS;

export function GuideGlyph({ name, size, strokeWidth = 1.7 }: { name: GuideGlyphName; size: number; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
