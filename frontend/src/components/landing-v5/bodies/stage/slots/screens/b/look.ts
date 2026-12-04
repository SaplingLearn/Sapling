/**
 * The desk's surfaces and layout classes (screens variant b), as literal
 * class strings for the Tailwind scanner. Tokens only.
 *
 * A sheet is the app's own card: solid paper, a hairline, the card radius,
 * the small shadow (the front one the medium). The sheets are pictures, so
 * a pointer does nothing to them. A keyboard's focus raises the focused
 * sheet above the desk (RAISED) and rings it with the brand outline, 6 px
 * up with the large shadow, on the tokens' --dur / --ease-out; under
 * reduced motion it does not travel. It may cover a neighbour's name while
 * focused; nothing ever draws a line through a neighbour's text.
 */
import type { WindowId } from './layout';

const FOCUS_RING =
  'outline-none focus-visible:[outline-style:solid] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-forest';

export const SHEET = `relative flex h-full scroll-mt-24 flex-col overflow-hidden rounded-lg border border-border bg-bg shadow-sm [transition:translate_var(--dur)_var(--ease-out),rotate_var(--dur)_var(--ease-out),box-shadow_var(--dur)_var(--ease-out)] motion-reduce:transition-none focus-visible:shadow-lg motion-safe:focus-visible:-translate-y-1.5 ${FOCUS_RING}`;
/** The front sheet at rest: the medium shadow. */
export const SHEET_FRONT = 'shadow-md';
/** The page under the strip: cropped by the sheet's edge, never scaled. */
export const SHEET_BODY = 'relative min-h-0 flex-1 overflow-hidden';
/** A keyboard-focused sheet is picked up: above every other sheet, square,
 *  and only as big as its page's natural stop (RAISED_BOX), so its edges
 *  land between a neighbour's lines, never through one. */
export const RAISED = 'z-30';
export const RAISED_BOX: Partial<Record<WindowId, string>> = {
  study: 'h-[258px] w-[306px]',
  calendar: 'h-[336px]',
};

/** The back sheets' turn at rest (layout.ts `rest`; a test holds them); a
 *  picked-up sheet lies square (rotate-0). */
export const ROT: Partial<Record<WindowId, string>> = {
  study: '-rotate-[1.8deg]',
  library: 'rotate-[1.6deg]',
};

/** Each sheet's place on the desk: layout.ts's rectangles, in pixels (a
 *  test holds the two together). */
export const POS: Record<WindowId, string> = {
  study: 'left-[0px] top-[24px] w-[420px] h-[330px]',
  calendar: 'left-[300px] top-[36px] w-[590px] h-[470px]',
  library: 'left-[660px] top-[0px] w-[460px] h-[340px]',
  cards: 'left-[0px] top-[276px] w-[300px] h-[451px]',
  guide: 'left-[324px] top-[391px] w-[364px] h-[383px]',
  grades: 'left-[672px] top-[350px] w-[448px] h-[409px]',
};

/** Each sheet's place in the pile (layout.ts's z, a test holds them). */
export const Z: Record<WindowId, string> = {
  study: 'z-1',
  calendar: 'z-3',
  library: 'z-2',
  cards: 'z-4',
  guide: 'z-5',
  grades: 'z-6',
};

/** The section's frame: the page's air; nothing pins. */
export const FRAME = 'flex flex-col gap-[clamp(28px,_4.5svh,_48px)] py-[clamp(72px,_12vh,_144px)]';

/** The desk's box: layout.ts's 1120 x 800, from 1280 px wide. */
export const DESK_BOX = 'mx-auto hidden h-[800px] w-[1120px] xl:block';

/** The pile's column: a phone's width, centred on a wider window. */
export const PILE_BOX = 'mx-auto w-full max-w-[560px] xl:hidden';

/** The phone's pile: each card sticks a header lower than the one before,
 *  so the pile keeps every label in view (literal tops for the scanner). */
export const PILE_TOPS = ['top-[76px]', 'top-[120px]', 'top-[164px]', 'top-[208px]', 'top-[252px]', 'top-[296px]'] as const;
/** Every card's slot in the pile: one height for all, so the cards leave the
 *  pile in the order they came (a sticky card lets go when its slot's foot
 *  meets the list's end). Each card inside is as tall as its page's natural
 *  stop (PILE_BODY). */
export const PILE_SLOT = 'h-[460px]';
/** Measured from 320 to 1279 px (the grades change layout at 640, the
 *  calendar's rows wrap a chip under 389, the guide's title takes a third
 *  line under 360): each card ends 16-36 px below its page's last row. */
export const PILE_BODY: Record<WindowId, string> = {
  calendar: 'h-[292px] max-[388px]:h-[312px] sm:h-[296px]',
  study: 'h-[216px]',
  cards: 'h-[412px]',
  guide: 'h-[344px] max-[359px]:h-[372px]',
  grades: 'h-[318px] sm:h-[364px]',
  library: 'h-[284px]',
};
export const PILE_CARD = `overflow-hidden rounded-lg border border-border bg-bg shadow-sm ${FOCUS_RING}`;
