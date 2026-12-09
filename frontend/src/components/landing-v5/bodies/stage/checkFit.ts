/**
 * The pinned stage's measures (PinnedLoop), and the quiz's air in its frame
 * (StageQuiz `fit`), with the arithmetic that keeps the longest question,
 * answered wrong, inside the shortest frame that pins.
 *
 * The quiz's spacings run linearly with the frame's height, from a compact
 * value in a frame FIT_LO px tall to the question screen's own value
 * (quiz/question/question.css) in one FIT_HI px tall, written as CSS clamps
 * in container query units (the frame is the container), so the browser
 * does the sum, not a resize listener.
 */

/** The pinned screen: the air above the stage, the caption row under the
 *  frame and the air below it, each a clamp of the window's height where it
 *  is one; and the frame's largest height. The air above is never less than
 *  the page's bar (it comes back when the reader scrolls up: 80 to 88 px
 *  tall, by the window's width) and a gap, so the bar never sits on the
 *  frame or the rail's heading. Literals for the class scanner; a test holds
 *  them to the numbers. */
export const NAV_CLEAR = 100;
export const PIN_PAD = { top: [NAV_CLEAR, 11, 112], bottom: [12, 3, 44] } as const;
export const PIN_PAD_CLASSES = 'pb-[clamp(12px,_3svh,_44px)] pt-[clamp(100px,_11svh,_112px)]';
/** The caption row's height and the gap above it: 14 px, 8 on a window
 *  SHORT px tall or less (the frame needs the room). The rail's foot
 *  padding is the two together (RAIL_FOOT), so it ends with the frame. */
export const CAPTION_ROW = 28;
export const CAPTION_GAP = 14;
export const CAPTION_GAP_SHORT = 8;
export const SHORT = 760;
export const CAPTION_GAP_CLASS = 'gap-3.5 [@media(max-height:760px)]:gap-2';
export const RAIL_FOOT = 'pb-[42px] [@media(max-height:760px)]:pb-9';
export const FRAME_MAX = 820;
export const FRAME_MAX_CLASS = 'max-h-[820px]';
/** The section's opening over the stage (LoopRail LoopHeader, PinnedLoop
 *  STAGE_AREAS) on a window taller than HEAD_SHORT px: its label, its D2
 *  statement and the row gap under them, at most (px). The stage grows by
 *  it, so the frame keeps FRAME_MAX (STAGE_MAX_CLASS). */
export const HEAD_SHORT = 820;
export const HEAD_ROW = 140;
export const STAGE_MAX_CLASS = 'max-h-[960px] [@media(max-height:820px)]:max-h-[820px]';

const clampPad = ([lo, svh, hi]: readonly [number, number, number], vh: number) => Math.min(hi, Math.max(lo, (svh * vh) / 100));

/** The pinned frame's height in a window `vh` px tall. */
export function pinnedFrameHeight(vh: number): number {
  const gap = vh <= SHORT ? CAPTION_GAP_SHORT : CAPTION_GAP;
  const head = vh > HEAD_SHORT ? HEAD_ROW : 0;
  return Math.min(FRAME_MAX, vh - clampPad(PIN_PAD.top, vh) - clampPad(PIN_PAD.bottom, vh) - CAPTION_ROW - gap - head);
}

/** The frame heights the spacings run between: FIT_LO is the frame of the
 *  shortest window that pins (680 px tall: a 13-inch laptop's browser);
 *  from FIT_HI (a 900 px window's frame is 722) the screen's own air. */
export const FIT_LO = 523;
export const FIT_HI = 700;

/** Each spacing's [compact, full] value, px. */
export const FIT_PARTS = {
  padY: [6, 36],
  stemMargin: [6, 32],
  stemSize: [20, 26],
  feedbackTop: [6, 20],
  optionGap: [4, 12],
  /** The room held for the stem (two lines at its size). */
  stemMin: [52, 72],
} as const satisfies Record<string, readonly [number, number]>;

type Part = keyof typeof FIT_PARTS;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** A part's value in a frame `h` px tall (what its clamp computes). */
export function partAt(part: Part, h: number): number {
  const [a, b] = FIT_PARTS[part];
  return Math.min(b, Math.max(a, a + ((h - FIT_LO) * (b - a)) / (FIT_HI - FIT_LO)));
}

/** A part's clamp, as a Tailwind arbitrary value (spaces as underscores). */
export function clampFor(part: Part): string {
  const [a, b] = FIT_PARTS[part];
  const slope = round((100 * (b - a)) / (FIT_HI - FIT_LO), 3);
  const at0 = round(a - (FIT_LO * (b - a)) / (FIT_HI - FIT_LO), 2);
  const sign = at0 < 0 ? '-' : '+';
  return `clamp(${a}px,_${slope}cqh_${sign}_${Math.abs(at0)}px,_${b}px)`;
}

/** The fit density's classes, for the screen's root (literals, for the
 *  class scanner; a test holds them to FIT_PARTS). */
export const FIT_DENSITY =
  'px-[clamp(20px,_3vw,_40px)] py-[clamp(6px,_16.949cqh_-_82.64px,_36px)] [--quiz-q-stem-my:clamp(6px,_14.689cqh_-_70.82px,_32px)] [--quiz-q-stem-fs:clamp(20px,_3.39cqh_+_2.27px,_26px)] [--quiz-q-feedback-mt:clamp(6px,_7.91cqh_-_35.37px,_20px)] [--quiz-q-stem-mh:clamp(52px,_11.299cqh_-_7.1px,_72px)]';
/** The gap between the answer rows. */
export const FIT_OPTION_GAP = '[&_[role=radiogroup]]:gap-[clamp(4px,_4.52cqh_-_19.64px,_12px)]';
