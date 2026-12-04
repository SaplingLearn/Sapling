/**
 * The desk's surfaces and layout classes (screens variant b), as literal
 * class strings for the Tailwind scanner. Tokens only.
 *
 * A sheet is the app's own card: solid paper, a hairline, the card radius,
 * the small shadow (the front one the medium). Lifted (pointer or focus) it
 * rises 6 px with the large shadow and keeps its place in the pile, so it
 * never covers another sheet's name. Motion is the tokens' (--dur,
 * --ease-out), translate only; under reduced motion a lift does not travel.
 * A keyboard's focus ring is drawn above the whole desk (RING), so no
 * neighbour hides any of it.
 */
import type { WindowId } from './layout';

export const SHEET =
  'relative flex h-full cursor-default flex-col overflow-hidden rounded-lg border border-border bg-bg shadow-sm outline-none [transition:translate_var(--dur)_var(--ease-out)] motion-reduce:transition-none';
export const SHEET_LIFTED = 'shadow-lg motion-safe:-translate-y-1.5';
/** The front sheet at rest: the medium shadow, no travel. */
export const SHEET_FRONT = 'shadow-md';
/** The page under the strip: cropped by the sheet's edge, never scaled. */
export const SHEET_BODY = 'relative min-h-0 flex-1 overflow-hidden';

/** The focus ring, over every sheet: a box on the focused sheet's place
 *  (POS, turned as the sheet is) and the ring 5 px outside it, lifted with
 *  the sheet. */
export const RING_BOX = 'pointer-events-none absolute z-40';
export const RING =
  'absolute -inset-[5px] rounded-[14px] border-2 border-brand-forest [transition:translate_var(--dur)_var(--ease-out)] motion-safe:-translate-y-1.5 motion-reduce:transition-none';

/** Each sheet's place on the desk: layout.ts's rectangles as percentages of
 *  the desk box (a test holds the two together). */
export const POS: Record<WindowId, string> = {
  study: 'left-[0%] top-[0%] w-[38.571%] h-[48.387%]',
  calendar: 'left-[26.429%] top-[6.452%] w-[50%] h-[66.129%]',
  library: 'left-[77.143%] top-[0.968%] w-[22.857%] h-[48.387%]',
  cards: 'left-[1.429%] top-[52.581%] w-[36.071%] h-[47.419%]',
  guide: 'left-[38.929%] top-[61.935%] w-[26.429%] h-[38.065%]',
  grades: 'left-[66.429%] top-[53.226%] w-[33.571%] h-[46.774%]',
};

/** Each sheet's place in the pile (layout.ts's z, a test holds them). */
export const Z: Record<WindowId, string> = {
  study: 'z-1',
  calendar: 'z-4',
  library: 'z-2',
  cards: 'z-3',
  guide: 'z-5',
  grades: 'z-6',
};

/** The section's frame: the page's air; nothing pins. */
export const FRAME = 'flex flex-col gap-[clamp(28px,_4.5svh,_48px)] py-[clamp(72px,_12vh,_144px)]';

/** The desk's box: the design's own height, so every page's telling part
 *  fits whatever the window's height. */
export const DESK_BOX = 'hidden lg:block lg:h-[600px] xl:h-[620px]';

/** The phone's pile: each card sticks a header lower than the one before,
 *  so the pile keeps every label in view (literal tops for the scanner). */
export const PILE_TOPS = ['top-[76px]', 'top-[120px]', 'top-[164px]', 'top-[208px]', 'top-[252px]', 'top-[296px]'] as const;
/** Each card's page area on the phone: one height for all, so the cards
 *  leave the pile in the order they came (a sticky card lets go when its
 *  foot meets the list's end). */
export const PILE_BODY = 'h-[340px]';
export const PILE_CARD = 'overflow-hidden rounded-lg border border-border bg-bg shadow-sm outline-none focus-visible:[outline-style:solid] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest';
