/**
 * What the act (kit/Constellation) says, and when. Each beat holds a stretch
 * of the pinned scroll (`from`..`to`, 0..1, in step with what the scene does
 * at that point: lib/landing/engine/constellation/scene `draw`), so every
 * line holds still long enough to be read before the next. The last beat is
 * the title card.
 */
export interface Beat {
  /** The beat's line, one node. */
  text: string;
  /** The sentence under it, if any. */
  line: string | null;
  /** Show the mastery key under it (the colour beat). */
  key?: boolean;
  from: number;
  to: number;
}

export const BEATS: readonly Beat[] = [
  { text: 'A course starts as words you don’t know', line: 'Sapling finds each one in your syllabus, slides and notes', from: -1, to: 0.14 },
  { text: 'Each idea leans on another', line: 'You can’t find eigenvalues without determinants, so the lines show what to learn first', from: 0.2, to: 0.38 },
  { text: 'Only your answers change the color', line: null, key: true, from: 0.48, to: 0.68 },
  { text: 'Now you can see the gaps', line: 'Three courses on one map, redrawn each time you answer a question', from: 0.76, to: 2 },
];

/** With a hand-off the title card leaves before the pin lets go, so the
 *  page moves on from the finished map, never from a title. */
export const HANDOFF_BEATS: readonly Beat[] = BEATS.map((b, i) => (i === BEATS.length - 1 ? { ...b, from: 0.7, to: 0.88 } : b));

/** A frame hand-off (Constellation `handoff="frame"`): after its beats the
 *  act's pin holds FRAME_ZONE more screens, in which the page moves the
 *  finished map into a frame of its own (bodies/stage/useHandOff). Only on
 *  a window the frame pins on (FRAME_QUERY, with motion allowed; elsewhere
 *  the act is the short runway's). */
export const FRAME_ZONE = 1;
export const FRAME_QUERY = '(min-width: 1024px) and (min-height: 680px)';
/** The pinned scroll the beats play over with a frame zone, in screens'
 *  hundredths (vh): the frame runway (Constellation FRAME_RUNWAY, 215 +
 *  FRAME_ZONE screens) less the window and the zone. */
export const FRAME_BEATS_VH = 215 + FRAME_ZONE * 100 - 100 - FRAME_ZONE * 100;

/** Where the frame does not pin (a phone, a small window; motion allowed),
 *  a frame hand-off happens in place: after its beats the act's pin holds
 *  PHONE_ZONE more screens (Constellation FRAME_RUNWAY), in which the map
 *  turns face-on and closes on MA 242, as the stacked stage's first graph
 *  draws it, the other courses fading (PHONE_FOCUS, shares of the zone);
 *  then the stage's ground rises over the act's last 26 screen-hundredths
 *  (its pull-up), carrying the act's caption up before it, never over it. */
export const PHONE_ZONE = 0.8;
export const PHONE_FOCUS = [0.04, 0.6] as const;
/** The flat MA 242 is centred this far down the window (share of its
 *  height): above the caption, and above where the ground stops rising. */
export const PHONE_CENTRE = 0.3;
/** The act's caption keeps this far (px) above the rising ground. */
export const PHONE_CAPTION_GAP = 28;
/** The act's own motion settles here when the hand-off is in place. */
export const PHONE_SETTLE_AT = [0.45, 0.9] as const;

/** With a frame hand-off, the act's own motion (its slow sway, the lean
 *  toward the pointer, a drag's turn, the bob) settles over this stretch
 *  of the beats, so the map hands over the same pose on every visit
 *  (scene.ts `settleAt`). Long, so its sway unwinds slower than the
 *  scroll's own turn and the picture never turns back on the way. */
export const SETTLE_AT = [0.45, 0.95] as const;

/** When the scene colours its points and names its concepts (scene.ts
 *  `colourAt`, `namesAt`): done before the colour beat is fully in, so the
 *  line "Only your answers change the color" lands on a coloured map. */
export const COLOUR_AT = [0.34, 0.5] as const;
export const NAMES_AT = [0.44, 0.56] as const;

/** How much of the scroll a beat takes to fade in or out. */
const FADE = 0.07;
/** The first line arrives while the stage is coming in, ahead of the
 *  points: fully there by the time a third of the stage is on screen. */
const FIRST_IN = [0.16, 0.32] as const;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** How visible beat `i` is (0..1), `enter` the share of the stage in the
 *  window and `through` the share of the pinned scroll behind the reader. */
export function beatShown(beat: Beat, i: number, enter: number, through: number): number {
  const arrived = i === 0 ? smooth(FIRST_IN[0], FIRST_IN[1], enter) : 1;
  return smooth(beat.from, beat.from + FADE, through) * (1 - smooth(beat.to, beat.to + FADE, through)) * arrived;
}
