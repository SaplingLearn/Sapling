/**
 * The desk's surfaces and the frame's layout classes (screens variant b),
 * as literal class strings for the Tailwind scanner. Tokens only.
 *
 * A sheet is the app's own card: solid paper, a hairline, the card radius,
 * the small shadow (the front one the medium). Lifted, it rises 6 px with
 * the large shadow. Motion is the tokens' (--dur, --ease-out), translate
 * only (the shadow changes at once); under reduced motion a lift does not
 * travel.
 */

export const SHEET =
  'relative flex h-full cursor-default flex-col overflow-hidden rounded-lg border border-border bg-bg shadow-sm outline-none [transition:translate_var(--dur)_var(--ease-out)] focus-visible:[outline-style:solid] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest motion-reduce:transition-none';
export const SHEET_LIFTED = 'shadow-lg motion-safe:-translate-y-1.5';
/** The front sheet at rest: the medium shadow, no travel. */
export const SHEET_FRONT = 'shadow-md';
/** The page under the strip: cropped by the sheet's edge, never scaled. */
export const SHEET_BODY = 'relative min-h-0 flex-1 overflow-hidden';

/** Where the desk pins: the stage's own rule (stage/usePinnedLoop
 *  PIN_QUERY), with motion allowed, as literal variants. */
export const TRACK = 'relative [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-[190svh]';

/** The frame: the page's air on a phone and when it does not pin; pinned,
 *  one sticky screen, clear of the page's bar, the desk filling what the
 *  heading leaves. */
export const FRAME =
  'flex flex-col gap-[clamp(28px,_4.5svh,_48px)] py-[clamp(72px,_12vh,_144px)] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:sticky [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:top-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-svh [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:pb-[clamp(20px,_4svh,_44px)] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:pt-[clamp(96px,_11svh,_112px)]';

/** The desk's box: a set height where it does not pin; pinned, the rest of
 *  the screen, never taller than the design's 720. */
export const DESK_BOX =
  'hidden lg:block lg:h-[clamp(480px,_62svh,_640px)] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-auto [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:max-h-[720px] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:min-h-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex-1';

/** The phone's pile: each card sticks a header lower than the one before,
 *  so the pile keeps every label in view (literal tops for the scanner). */
export const PILE_TOPS = ['top-[76px]', 'top-[120px]', 'top-[164px]', 'top-[208px]', 'top-[252px]', 'top-[296px]'] as const;
/** Each card's page area on the phone: as tall as its telling part needs. */
export const PILE_HEIGHT = {
  calendar: 'h-[352px]',
  study: 'h-[392px]',
  cards: 'h-[336px]',
  guide: 'h-[300px]',
  grades: 'h-[300px]',
  library: 'h-[300px]',
} as const;
export const PILE_CARD = 'overflow-hidden rounded-xl border border-border bg-bg shadow-sm outline-none focus-visible:[outline-style:solid] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest';
