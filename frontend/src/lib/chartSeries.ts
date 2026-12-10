/**
 * The colours a chart's series are drawn in, in order.
 *
 * One list, because two charts in the same app showing "the first series"
 * in two different colours teaches a student that the colour means
 * something it does not. Read by the study guide's charts
 * (`studyGuide/reader/blocks/ChartSvg`) and by the quiz's data questions
 * (`quizV2/types/Chart`).
 *
 * Tokens rather than hex, so a theme change reaches them; index with
 * `SERIES_COLORS[i % SERIES_COLORS.length]` so a fifth series wraps
 * instead of coming out undefined.
 */
export const SERIES_COLORS = ["var(--brand-forest)", "var(--info)", "var(--warn)", "var(--c-plum)"];
