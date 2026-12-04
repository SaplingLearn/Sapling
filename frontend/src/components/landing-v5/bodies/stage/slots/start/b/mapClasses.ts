/**
 * The new map's one change, as CSS on the app's own graph marks
 * (components/graph/KnowledgeGraph2D: each node a `graph-node` group, in the
 * order the graph is handed its nodes, its mark `graph-node-circle`; each
 * link a `graph-edge` line), keyed on the lane's `data-appear`:
 *
 *   armed  nothing drawn yet (the graph is laid out, at rest, unseen);
 *   in     the course's hub first, then its concepts in syllabus order,
 *          each fading in as its mark grows from 60% to full size about
 *          its own centre, the gaps shrinking (a wave, not a metronome);
 *          the links last, as the last concepts land (the graph's own
 *          link transition is inline, so this one is important).
 *
 * Opacity and scale only. The node's delay is a custom property (--d) its
 * mark inherits, so one rule per node sets both. Whole literals, for
 * Tailwind's class scanner; no underscore inside an attribute value.
 */

/** Hidden, before the change. */
export const ARMED =
  'data-[appear=armed]:[&_[data-testid=graph-node]]:!opacity-0 data-[appear=armed]:[&_[data-testid=graph-node-circle]]:scale-[0.6] data-[appear=armed]:[&_[data-testid=graph-edge]]:opacity-0';

/** How each part arrives. */
export const ARRIVAL =
  '[&_[data-testid=graph-node]]:![transition:opacity_460ms_var(--ease-out)_var(--d,0ms)] [&_[data-testid=graph-node-circle]]:[transform-box:fill-box] [&_[data-testid=graph-node-circle]]:origin-center [&_[data-testid=graph-node-circle]]:[transition:scale_560ms_var(--ease-out)_var(--d,0ms)] [&_[data-testid=graph-edge]]:![transition:opacity_480ms_var(--ease-out)_520ms]';

/** The concepts' delays, after the hub (child 1): 150, 110, 95, 85, 75, 65
 *  and 60 ms apart. */
export const WAVE =
  '[&_[data-testid=graph-node]:nth-child(2)]:[--d:150ms] [&_[data-testid=graph-node]:nth-child(3)]:[--d:260ms] [&_[data-testid=graph-node]:nth-child(4)]:[--d:355ms] [&_[data-testid=graph-node]:nth-child(5)]:[--d:440ms] [&_[data-testid=graph-node]:nth-child(6)]:[--d:515ms] [&_[data-testid=graph-node]:nth-child(7)]:[--d:580ms] [&_[data-testid=graph-node]:nth-child(8)]:[--d:640ms]';

/** The hub anchors the course without leading it: its mark at 72% about
 *  its centre and toned back (the loop's map takes it to half; here the
 *  course is the subject), its name raised to meet it. Keyed on `in`, so it
 *  wins over ARMED's start and grows from there with the rest. */
export const HUB =
  'data-[appear=in]:[&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:scale-[0.72] [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:opacity-75 [&_[data-node-id^=subject]_text]:-translate-y-2.5';

/** Under reduced motion the map is simply there. */
export const STILL =
  'motion-reduce:[&_[data-testid=graph-node]]:![transition:none] motion-reduce:[&_[data-testid=graph-node-circle]]:[transition:none] motion-reduce:[&_[data-testid=graph-edge]]:![transition:none]';
