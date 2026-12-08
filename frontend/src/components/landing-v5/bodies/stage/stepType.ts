/**
 * The type of a step in the loop stage, shared by the pinned rail and the
 * stacked page so one role has one size: a step's name at the kit's
 * list-name size (Answers' questions, the index's tools) and its line at the
 * kit's list-line size (the act's list). Colour is the caller's (the rail
 * dims the steps that are not current).
 */
export const STEP_NAME = 'font-display text-[length:clamp(1.25rem,_1.7vw,_1.5rem)] font-semibold leading-[1.25] tracking-[-0.01em]';
export const STEP_LINE = 'm-0 max-w-[40ch] pl-[42px] text-[length:clamp(15px,_1.15vw,_17px)] leading-[1.5] text-pretty';
/** The step's number, in a 28 px circle (filled when current). Proportional
 *  figures: SUSE's tabular 1 is a bare stroke that reads as an l. */
export const STEP_NUMBER = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold';
