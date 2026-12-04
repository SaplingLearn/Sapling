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
  { text: 'A hundred names you don’t know yet.', line: 'Every concept in your course starts as a stranger.', from: -1, to: 0.14 },
  { text: 'You study. They connect.', line: 'Every quiz, note and card draws a line.', from: 0.2, to: 0.38 },
  { text: 'Mastery is the color.', line: null, key: true, from: 0.48, to: 0.68 },
  { text: 'See what you know.', line: 'Your whole semester, one living map, updated as you learn.', from: 0.76, to: 2 },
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

/** When the scene colours its points and names its concepts (scene.ts
 *  `colourAt`, `namesAt`): done before the colour beat is fully in, so the
 *  line "Mastery is the color." lands on a coloured map. */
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
