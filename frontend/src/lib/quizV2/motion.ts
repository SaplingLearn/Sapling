/**
 * Quiz v2's motion, as numbers.
 *
 * Source of truth for the VALUES is the prototype (`Quiz Simulation.dc.html`
 * in docs/design/quiz-v2-reference/, cited below as `Sim:line`) and its
 * handoff, section 5 ("Motion, transitions and timing", cited as `§5.x`).
 * Where the handoff's prose and the prototype's code disagree, the code wins
 * and the entry says so.
 *
 * Two kinds of entry:
 *  - CSS-backed (`QUIZ_DURATION_MS`, `QUIZ_EASE`, `QUIZ_GLOBAL_BACKED`): each
 *    has a `--quiz-dur-*` / `--quiz-ease-*` custom property in
 *    components/quizV2/quizV2.module.css, and `motion.test.ts` fails when the
 *    two sides drift or when one has an entry the other lacks. In a stylesheet
 *    write the variable, never the number.
 *  - JS-only (`QUIZ_TIMING_MS`, `QUIZ_STAGGER`, `QUIZ_VARIANTS`): sequencing
 *    delays, stagger formulas and per-use values a single CSS class cannot
 *    carry. Nothing in CSS mirrors them.
 *
 * Durations are milliseconds here (the app's `MOTION.duration` in
 * designTokens.ts is seconds, for framer-motion; these feed CSS and timers).
 */

import type { Bezier } from "@/lib/designTokens";

/**
 * `--quiz-dur-<key>`: how long each animation runs, ms.
 * `ease` below is the CSS keyword the prototype writes or implies.
 */
export const QUIZ_DURATION_MS = {
  /** qs-up on the answer component and verdict banner. §5.2; Sim:250 (`.4s`, the answer), Sim:615 (banner). Other rows run .2-.5s (see QUIZ_VARIANTS.up). */
  up: 400,
  /** qs-up on the "How to answer" popover: `.22s ease`, no spring. Sim:240. */
  "up-fast": 220,
  /** qs-pop, a correct answer. §5.2; Sim:1503 (`qs-pop .4s ease`). */
  pop: 400,
  /** qs-shake, a wrong answer. §5.2; Sim:1503 (`qs-shake .45s ease`). */
  shake: 450,
  /** qs-float, the XP delta rising off the counter. §5.2; Sim:210 (`1.1s`). The hint float at Sim:635 is 1.2s but under mastery XP it is not built. */
  float: 1100,
  /** qs-sq, a chip or verdict mark landing. §5.3; Sim:163, 224, 266 (`.35s`; Sim:615-618 use `.4s .1s`, Sim:742 `.4s`). */
  sq: 350,
  /** qs-fade, the "Skipped earlier" pill and model answers. §5.2; Sim:220, 315, 372 (`.3s`). The scrims use `.2s`: QUIZ_VARIANTS.scrimFade. */
  fade: 300,
  /** qs-dialog, the Leave dialog. §5.2; Sim:815 (`.28s`). The shortcuts popover is `.2s`: QUIZ_VARIANTS.popoverDialog. */
  dialog: 280,
  /** qs-drawer, the study guide sliding in. §5.2; Sim:671 (`.32s`). */
  drawer: 320,
  /** The question sliding in between items (`transform .32s`, `opacity .32s`). §5.1; Sim:1457 (`SLIDE.in`). */
  slide: 320,
  /** The question sliding OUT before the next one mounts (`transform .19s ease-in, opacity .19s ease-in`, to translateX(-48px)). Sim:1052, 1457 (`SLIDE.out`). */
  "slide-out": 190,
  /** qs-flip, a hint card flipping down. §5.3; Sim:578 (`.45s`). */
  flip: 450,
  /** qs-dot, one typing dot's cycle. §5.3; Sim:561 (`1s`, delays 0 / .15 / .3s: QUIZ_STAGGER.typingDot). */
  dot: 1000,
  /** qs-skel, the shimmer on "Building your quiz". §5.1; Sim:61 (`1.6s linear`). */
  skel: 1600,
  /** qs-spin on the Check button. Sim:660 (`0.9s`). §5.2 says `.7s`; that is the mic's transcribing spinner (Sim:310, 388). The prototype also uses `.8s` (Sim:164). */
  spin: 900,
  /** qs-drop, a dropdown or panel opening. §5.2; Quiz Launcher 7:104 (`180ms`). */
  drop: 180,
  /** A raised key pressed: transform and box-shadow. §5.2; Sim:139, 634 (`80ms`; Setup:113 is 120ms for rows: QUIZ_VARIANTS.pressRow). */
  press: 80,
  /** Background and border colour changes on a key or row. Sim:266, 296 (`.2s`). */
  tone: 200,
  /** The session progress bar's width. §5.2; Sim:189 (`.6s`). */
  progress: 600,
  /** The progress bar's colour turning gold in the retry round. §5.2; Sim:189 (`background .3s`). */
  "progress-tone": 300,
  /** The builder's step bar width. §5.1; Sim:156 (`width .7s`). */
  build: 700,
  /** The summary's mastery-gain segment growing. §5.1; Sim:768 (`width 1.2s`, after a .5s delay: QUIZ_STAGGER.masteryGrow). */
  grow: 1200,
  /** The summary's per-question time bars rising. §5.1; Sim:786 (`height .9s`, delay .5s + k x .03s: QUIZ_STAGGER.timeBar). */
  rise: 900,
  /** Every movement under `prefers-reduced-motion: reduce` becomes an opacity fade this long. §5, "Reduced motion". */
  reduced: 120,
} as const;

/**
 * `--quiz-ease-<key>`: easings. `ease` and `ease-out` are the CSS keywords
 * (the prototype writes them or leaves them implied), kept as their defined
 * curves so one test can compare them with a custom property.
 */
export const QUIZ_EASE = {
  /** CSS `ease`, the default when the prototype writes no curve. */
  ease: [0.25, 0.1, 0.25, 1],
  /** CSS `ease-out`: qs-float (Sim:210) and the incoming question's opacity (Sim:1457). */
  decel: [0, 0, 0.58, 1],
  /** CSS `ease-in`: the outgoing question, which leaves faster than it arrived (Sim:1457). */
  accel: [0.42, 0, 1, 1],
  /** `cubic-bezier(.2,1.2,.4,1)`: a slight overshoot. qs-up on the answer (Sim:250), qs-dialog (Sim:815). */
  spring: [0.2, 1.2, 0.4, 1],
  /** `cubic-bezier(.2,1,.4,1)`: the question's slide (Sim:1457) and the drawer (Sim:671). */
  slide: [0.2, 1, 0.4, 1],
  /** `cubic-bezier(.3,1.3,.5,1)`: the progress bar's width, a small overshoot. Sim:189. */
  overshoot: [0.3, 1.3, 0.5, 1],
  /** `cubic-bezier(.3,1,.4,1)`: the summary's growing bars. Sim:768, 786. */
  settle: [0.3, 1, 0.4, 1],
  /** `cubic-bezier(.2,.8,.2,1)`: dropdowns. Quiz Launcher 7:104. */
  drop: [0.2, 0.8, 0.2, 1],
  /** `cubic-bezier(.3,.6,.6,1)`: one piece of confetti falling. Sim:807. */
  fall: [0.3, 0.6, 0.6, 1],
} as const satisfies Record<string, Bezier>;

/**
 * Prototype timings that EQUAL a global token, so the module uses the token
 * and defines no `--quiz-*` variable. The test checks each against
 * globals' `:root`.
 */
export const QUIZ_GLOBAL_BACKED = {
  /** qs-note, the toast: `.22s cubic-bezier(.2,.7,.2,1)` (Sim:827) is `--dur` with `--ease`. */
  note: { durationToken: "--dur", durationMs: 220, easeToken: "--ease", ease: [0.2, 0.7, 0.2, 1] as Bezier },
  /** The builder bar's curve, `cubic-bezier(.4,0,.2,1)` (Sim:156), is `--ease-in-out`. Its duration is `--quiz-dur-build`. */
  buildEase: { easeToken: "--ease-in-out", ease: [0.4, 0, 0.2, 1] as Bezier },
  /** The screen-to-screen fade, `opacity .22s ease` (Sim:42), is `--dur`. Its curve is the CSS keyword. */
  screenFade: { durationToken: "--dur", durationMs: 220 },
} as const;

/**
 * Delays that SEQUENCE the interface in JavaScript, ms. Each cites the
 * prototype timer. None is CSS.
 */
export const QUIZ_TIMING_MS = {
  /** `go()`: the old screen fades out for this long before the next mounts (Sim:1028). */
  screenSwap: 230,
  /** The builder's skeleton shows this long on arrival (Sim:1025). */
  builderSkeleton: 1100,
  /** The summary waits this long before its count-ups and bars start (`sumReady`, Sim:1027). */
  summaryReady: 350,
  /** `slideTo()`: the question slides out over this long, ease-in, to translateX(-48px) (Sim:1052, 1457). */
  slideOut: 190,
  /** "Building your quiz": a new step becomes active every this long (Sim:1039). */
  buildStep: 1400,
  /** After the fourth step, hold this long, then the first question (Sim:1037). */
  buildDone: 500,
  /** A tip shows for this long before the next fades (Sim:1034-1035). The app holds 7000 (`TIP_MS`, QuizV2Loading.tsx:63). */
  tipHold: 3000,
  /** A tip fades out for this long before the text swaps (Sim:1034). */
  tipFade: 250,
  /** A plain notification closes itself after this long; sticky ones wait for "Got it" (Sim:1042). */
  noteClose: 3200,
  /** The XP float is removed after this long (Sim:1048); it matches `QUIZ_DURATION_MS.float`. */
  xpFloat: 1100,
  /** The hint float (Sim:1167). Not built: under mastery XP a hint has no XP of its own (§5.2). */
  hintFloat: 1200,
  /** The level-up burst is removed after this long (Sim:1129). Not built. */
  burst: 1800,
  /** Deterministic types resolve a Check after this long in the prototype (Sim:1118). Production waits for the server (§5.2). */
  checkResolve: 750,
  /** Predict and reveal: the answer is checked this long after Lock in (Sim:1219). */
  predictReveal: 2000,
  /** Dialogue: the typing indicator shows this long before the classmate's reply (Sim:1212). */
  dialogueTyping: 1100,
  /** Mic: the transcribing spinner shows this long (Sim:1206). */
  micTranscribe: 1400,
  /** The stopwatch, the mic seconds counter (Sim:1205) and the stopwatch's tick (Sim:1011). */
  secondTick: 1000,
  /** The XP counter and the summary's count-up tick every this long (Sim:1014, 1015). */
  countTick: 30,
  /** The XP header counter moves by max(1, round(|diff| / this)) per tick (Sim:1013). */
  xpCounterDivisor: 6,
  /** The summary's net-XP count-up moves by max(1, round(|remaining| / this)) per tick (Sim:1014). */
  summaryCounterDivisor: 14,
  /** "Show 'checking...'" after this long (§5.2). Production only. */
  checkingLabelAfter: 1500,
  /** Time out a Check into the error state after this long (§5.2). Production only. */
  checkTimeout: 20000,
} as const;

/** Stagger and delay formulas, in seconds, written as the prototype computes them. */
export const QUIZ_STAGGER = {
  /** Session-start type rows: `qs-up .5s` at 0.3s + i x 0.05s (Sim:113, 1399). */
  startRow: { base: 0.3, step: 0.05 },
  /** Retry-intro missed list: 0.15s + i x 0.1s (Sim:1533). */
  retryMissed: { base: 0.15, step: 0.1 },
  /** Summary answer squares, `qs-sq .4s`: 0.4s + i x 0.08s; retry squares continue the sequence (Sim:742, 1401). */
  summarySquare: { base: 0.4, step: 0.08 },
  /** Summary stat rows, `qs-up .4s`: 0.5s + i x 0.12s (Sim:750, 1409). */
  summaryStat: { base: 0.5, step: 0.12 },
  /** Summary time bars: 0.5s + k x 0.03s (Sim:786, 1453). */
  timeBar: { base: 0.5, step: 0.03 },
  /** Summary mastery gain: `width 1.2s` after 0.5s (Sim:768). */
  masteryGrow: { base: 0.5, step: 0 },
  /** "What you learned" paragraphs, `qs-up .5s` at 0.6s then 0.8s (Sim:797-798). */
  learned: { base: 0.6, step: 0.2 },
  /** Explain rubric rows, `qs-up .35s`: 0.15s + i x 0.15s (Sim:1345). */
  rubric: { base: 0.15, step: 0.15 },
  /** Predict-and-reveal stages, `qs-up .45s`: 0s, 0.6s, 1.2s (Sim:437, 1276). */
  revealStage: { base: 0, step: 0.6 },
  /** Typing dots: delays 0, .15s, .3s (Sim:561). */
  typingDot: { base: 0, step: 0.15 },
  /** The level-up chip in the summary, `qs-sq .4s` at 1.4s (Sim:764). */
  levelUp: { base: 1.4, step: 0 },
} as const;

/** Confetti (§5.1; Sim:807, 977): 70 pieces, each its own length and start. */
export const QUIZ_CONFETTI = {
  pieces: 70,
  /** Seconds: duration = 2.2 + r x 1.6 (2.2 to 3.8s). */
  durationS: { min: 2.2, max: 3.8 },
  /** Seconds: delay = r x 0.9 (0 to 0.9s). */
  delayS: { min: 0, max: 0.9 },
} as const;

/**
 * Per-use values the prototype writes that one CSS class cannot carry. Where
 * the app's class has the dominant value (see `QUIZ_DURATION_MS`), these are
 * what a use that differs would need.
 */
export const QUIZ_VARIANTS = {
  /** qs-up elsewhere (ms): header chips .35s (Sim:231), "How to answer" .22s (Sim:240), summary rows .4s `ease` (Sim:712, 750), learned .5s (Sim:797), rubric .35s (Sim:396), reveal .45s (Sim:437), session start rows .5s spring (Sim:113), hint note .2s (Sim:657). The summary uses `ease`, not the spring. */
  up: { fast: 220, base: 350, slow: 450, start: 500 },
  /** The scrim behind the drawer and Leave dialog: `qs-fade .2s` (Sim:670, 814). */
  scrimFade: 200,
  /** The shortcuts popover: `qs-dialog .2s` (Sim:685), with the default curve, not the spring. */
  popoverDialog: 200,
  /** Rows press for 120ms (Setup:113, Launcher:230), not 80. */
  pressRow: 120,
  /** Segmented controls and switches: colour, shadow 200ms, transform 160ms (Sim:644; Launcher:106). */
  segmented: { colorMs: 200, transformMs: 160 },
  /** Toggle knob `left` (ms): 160 (Sim:136, Setup:162) or 200 with `cubic-bezier(.3,.7,.3,1.2)` (Launcher:327). */
  toggleKnob: { ms: 160, launcherMs: 200, launcherEase: [0.3, 0.7, 0.3, 1.2] as Bezier },
  /** The question sliding OUT: 190ms ease-in, to translateX(-48px). Sim:1457. */
  slideOut: { ms: 190, ease: "ease-in", distancePx: -48 },
  /** The question's entry offset before it slides in, px. Sim:1457. */
  slideInOffsetPx: 48,
  /** The other qs-spin runs, ms: .7 transcribing (Sim:310, 388), .8 (Sim:164). */
  spinOther: { transcribing: 700, small: 800 },
  /** The wager and answer dim `opacity .3s` / `.4s` (Sim:161, 641). */
  opacityFade: { ms: 300, longMs: 400 },
  /** The "Position" markers: `left .25s cubic-bezier(.2,1.2,.4,1)` (§5.3). */
  positionMarker: { ms: 250, ease: [0.2, 1.2, 0.4, 1] as Bezier },
  /** The ranking list's drag spring: `transform .28s cubic-bezier(.2,1.3,.4,1)`, rows 68px apart (§5.3). */
  sequenceSpring: { ms: 280, ease: [0.2, 1.3, 0.4, 1] as Bezier, rowPx: 68 },
  /** Question-type picker previews loop every 3.8s (§5.3). */
  pickerPreviewLoopMs: 3800,
} as const;
