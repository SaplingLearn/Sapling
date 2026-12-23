/**
 * The landing's type below the hero: three display steps, one sentence size
 * and one label style, plus the page's measure and section air. Class
 * strings on the existing tokens (no new design tokens: those belong to the
 * design-system pipeline), so every section speaks in one voice.
 *
 *   D1  the page's largest words: the act's title card and the ending only.
 *   D2  the act's beats; a statement that stands alone, with no frame.
 *   D3  every statement beside or above a product frame.
 *
 * Every display step is one line (oneLine.ts: no wrapping, and the size
 * comes down where the words would not fit; each statement's element takes
 * `fitOneLine` as its ref). A statement is one text node: never split into
 * words or letters for an animation.
 */
import { ONE_LINE } from './oneLine';

const DISPLAY = `m-0 font-display font-semibold tracking-[-0.02em] text-moss-900 ${ONE_LINE}`;

export const D1 = `${DISPLAY} text-[length:clamp(2.75rem,_6.6vw,_6rem)] leading-[1.0]`;
export const D2 = `${DISPLAY} text-[length:clamp(2.25rem,_4.4vw,_4rem)] leading-[1.04]`;
export const D3 = `${DISPLAY} text-[length:clamp(2rem,_3.6vw,_3.25rem)] leading-[1.06]`;

/** The display step's class string, by name. */
export const DISPLAY_STEP = { d1: D1, d2: D2, d3: D3 } as const;
export type DisplayStep = keyof typeof DISPLAY_STEP;

/** The one sentence under a statement: 16 px on a phone, 19 px wide. */
export const SENTENCE = 'm-0 text-[length:clamp(16px,_1.25vw,_19px)] leading-[1.55] text-moss-700 text-pretty';

/** A section's one short label: sentence case, no tracked capitals. */
export const LABEL = 'm-0 font-sans text-lg font-semibold leading-[1.3] text-brand-forest';

/** A text link's target on a touch screen: it reaches 12 px past the words
 *  above and below (44 px and more for one line of type), as an overlay, so
 *  the line keeps its height and nothing moves. The stage's own links do
 *  the same at every pointer (graphFoot LINK). */
export const TOUCH_LINK =
  "relative [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-[-8px] [@media(pointer:coarse)]:after:inset-y-[-12px] [@media(pointer:coarse)]:after:content-['']";

/** Side gutter (the nav's and the hero's) and the page's measure. */
export const WRAP = 'mx-auto w-full max-w-[1400px] px-[max(4.2vw,_22px)]';
/** The air above and below a section. */
export const SECTION_Y = 'py-[clamp(72px,_12vh,_144px)]';
/** Tighter air for the page's tail (index, answers, ending): about 135 px
 *  between two such sections at 1440 x 900. */
export const SECTION_Y_TIGHT = 'py-[clamp(48px,_7.5vh,_72px)]';
/** A comfortable line for a sentence or a list beside a statement. */
export const MEASURE = 'max-w-[36ch]';
