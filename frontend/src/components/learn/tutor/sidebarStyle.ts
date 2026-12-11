// The Tutor sidebar's surfaces (board 11), shared with the Study sidebar
// (study/StudySidebar.tsx) so the two sidebars are one design: the panel
// flush at the page's left edge, a head that stays put, the lists under it
// that scroll alone and fade out at the bottom, and the 34px row whose
// current one is raised. Class strings, not components: each sidebar's rows
// say different things, and Tailwind reads class names literally.

/** The panel: the Tutor's width (SIDEBAR_W, 252px), its own fill, a hairline on its right. */
export const SIDEBAR_PANEL =
  "flex w-63 min-w-0 shrink-0 flex-col overflow-hidden border-r border-r-border bg-bg-subtle";

/** The head (title and hide button, then the sidebar's own actions): it never scrolls. */
export const SIDEBAR_HEAD = "flex shrink-0 flex-col gap-4.5 px-3 pt-4 pb-4.5";

/** The head's title row: the title at the left, the hide button at the right. */
export const SIDEBAR_TITLE_ROW = "flex items-center justify-between px-1.5";

/** Only the lists scroll; their last rows fade out at the bottom edge, so a
 *  long list reads as one that goes on rather than one cut off mid-row. */
export const SIDEBAR_LISTS =
  "flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-3 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-var(--spacing)*8),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0";

/** A sidebar row (board 11 `.tz-row`): 34px, the current one (`aria-current`) raised. */
export const SIDEBAR_ROW =
  "flex min-h-8.5 w-full cursor-pointer gap-2.25 rounded-sm border border-transparent bg-transparent px-2 py-1.25 text-left font-sans text-md text-text-dim transition-colors hover:bg-bg-soft hover:text-text aria-[current=true]:border-border aria-[current=true]:bg-bg-panel aria-[current=true]:font-semibold aria-[current=true]:text-text aria-[current=true]:shadow-sm";

/** A section of rows under its head. */
export const SIDEBAR_SECTION = "flex flex-col gap-0.5";
