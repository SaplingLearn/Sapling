/**
 * The Thread graphs' presentation (MapChapter's map, Payoff's mirror), as
 * CSS on the app's own marks (components/graph/KnowledgeGraph2D: each node a
 * `graph-node` group named by `data-node-id`, its mark `graph-node-circle`,
 * a hub's name `graph-course-label`, a concept's name a plain `text`).
 * Selected by the graph's identity attributes (ids and testids, the ones
 * its own tests assert by), never by a fill or a size. Whole literals, for
 * Tailwind's class scanner; thread.test holds the concept id in them to the
 * sample semester's.
 *
 * Kit workaround: GraphFrame takes no hub, label or surface props yet
 * (kitIssues); HUB_DOWN is the literal Stage uses (bodies/stage/
 * graphClasses), copied rather than imported across bodies.
 */

/** Each course hub's mark at half size, scaled about its own centre, and
 *  toned back (its name stays): the hub anchors its course; the followed
 *  concept is the picture's subject, its darkest and most saturated mark. */
export const HUB_DOWN =
  '[&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:[transform-box:fill-box] [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:origin-center [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:scale-[0.5] [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:opacity-55';

/** Every name on the map with a halo of the frame's paper, so a link's
 *  arrowhead passes behind a word, never over it: wide enough (5 px each
 *  side) to close the gap between two words of one name, where an edge
 *  coming up from under a node otherwise shows its tip. */
export const HALO_ON_PAPER =
  '[&_[data-testid=graph-node]_text]:[paint-order:stroke] [&_[data-testid=graph-node]_text]:[stroke:var(--color-bg)] [&_[data-testid=graph-node]_text]:[stroke-width:10px] [&_[data-testid=graph-node]_text]:[stroke-linejoin:round]';

/** The same halo in the band's moss, for the mirror, which has no card. */
export const HALO_ON_BAND =
  '[&_[data-testid=graph-node]_text]:[paint-order:stroke] [&_[data-testid=graph-node]_text]:[stroke:var(--color-moss-100)] [&_[data-testid=graph-node]_text]:[stroke-width:10px] [&_[data-testid=graph-node]_text]:[stroke-linejoin:round]';

/** The mirror names only what it is there to show: Eigenvalues, in full,
 *  and the course; every other concept is its mark. */
export const LEAD_NAME_ONLY =
  '[&_[data-testid=graph-node]:not([data-node-id="sample-ma242:Eigenvalues"])_text:not([data-testid=graph-course-label])]:hidden [&_[data-node-id="sample-ma242:Eigenvalues"]_text]:!opacity-100';

/** What the literals name, for the test to hold to the fixtures. */
export const NAMED = { concept: 'sample-ma242:Eigenvalues', hubPrefix: 'subject' } as const;
