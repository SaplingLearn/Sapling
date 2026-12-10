// The Tutor's side gutter, one value for every screen (course page, home,
// session header and strips, the chat log and composer, the artifacts pane):
// `--tutor-gutter`, set on the Tutor's shell (tutor.module.css `.shell`).
export const TUTOR_GUTTER = "px-(--tutor-gutter)";

// The course page's gutter (owner, 2026-12-01: the page fills the width, with
// wide padding at the sides; 2026-12-03: a third less of it): 12% of the
// page's width, at least 24px and at most 213px (two thirds of 320px); 24px
// on a phone.
export const COURSE_GUTTER = "px-[clamp(var(--sp-12),12cqw,calc(var(--sp-32)*10/3))] max-md:px-(--sp-12)";
