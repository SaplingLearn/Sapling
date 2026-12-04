/**
 * The new map's one change, as CSS on the app's own graph marks
 * (components/graph/KnowledgeGraph2D: each node a `graph-node` group, in the
 * order the graph is handed its nodes, its mark `graph-node-circle`; each
 * link a `graph-edge` line), keyed on the lane's `data-appear`:
 *
 *   armed  the course's hub alone: the map of a course with no files yet
 *          (the graph read draws a hub for every enrolled course, concepts
 *          or not: backend services/graph_service.py:455-487);
 *   in     its concepts, each fading in as its mark grows from 60% to full
 *          size about its own centre, the gaps shrinking (a wave, not a
 *          metronome); the spokes last, as the last concepts land (the
 *          graph's own link transition is inline, so this one is
 *          important).
 *
 * Opacity and scale only. The node's delay is a custom property (--d) its
 * mark inherits, so one rule per node sets both. Whole literals, for
 * Tailwind's class scanner; no underscore inside an attribute value.
 */

/** Hidden, before the change. */
export const ARMED =
  'data-[appear=armed]:[&_[data-testid=graph-node]:not([data-node-id^="subject"])]:!opacity-0 data-[appear=armed]:[&_[data-testid=graph-node]:not([data-node-id^="subject"])_[data-testid=graph-node-circle]]:scale-[0.6] data-[appear=armed]:[&_[data-testid=graph-edge]]:opacity-0';

/** How each part arrives (token durations: a concept's fade --dur-slow,
 *  its growth --dur-slower; the spokes after the wave). */
export const ARRIVAL =
  '[&_[data-testid=graph-node]]:![transition:opacity_var(--dur-slow)_var(--ease-out)_var(--d,0ms)] [&_[data-testid=graph-node-circle]]:[transform-box:fill-box] [&_[data-testid=graph-node-circle]]:origin-center [&_[data-testid=graph-node-circle]]:[transition:scale_var(--dur-slower)_var(--ease-out)_var(--d,0ms)] [&_[data-testid=graph-edge]]:![transition:opacity_var(--dur-slow)_var(--ease-out)_var(--dur-slow)]';

/** The concepts' delays, after the hub (child 1): 0, then 110, 95, 85, 75,
 *  65 and 60 ms apart. */
export const WAVE =
  '[&_[data-testid=graph-node]:nth-child(3)]:[--d:110ms] [&_[data-testid=graph-node]:nth-child(4)]:[--d:205ms] [&_[data-testid=graph-node]:nth-child(5)]:[--d:290ms] [&_[data-testid=graph-node]:nth-child(6)]:[--d:365ms] [&_[data-testid=graph-node]:nth-child(7)]:[--d:430ms] [&_[data-testid=graph-node]:nth-child(8)]:[--d:490ms]';

/** Read as the payoff, not a sketch. The app fades a legible graph's names
 *  with its zoom (about 0.5 at the zoom a frame this size settles on, under
 *  AA): here every name is drawn whole, in the app's own label colour. Its
 *  spokes (solid lines, hub to concept) are drawn at a weight the eye can
 *  follow. */
export const LEGIBLE =
  '[&_[data-testid=graph-node]_text]:opacity-100 [&_[data-testid=graph-edge]]:[stroke-opacity:0.55]';

/** Under reduced motion the map is simply there. */
export const STILL =
  'motion-reduce:[&_[data-testid=graph-node]]:![transition:none] motion-reduce:[&_[data-testid=graph-node-circle]]:[transition:none] motion-reduce:[&_[data-testid=graph-edge]]:![transition:none]';
