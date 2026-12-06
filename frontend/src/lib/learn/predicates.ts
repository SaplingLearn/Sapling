/** The loop screen's busy and visibility unions, named so a long condition
 *  reads as a list. Pure. */

/** True when any flag is set. */
export const anyOf = (...flags: boolean[]): boolean => flags.some(Boolean);
/** True when every flag is set. */
export const allOf = (...flags: boolean[]): boolean => flags.every(Boolean);
