/**
 * The stage graph's presentation (StageGraph), as CSS on the app's own
 * marks (components/graph/KnowledgeGraph2D: each node a `graph-node` group
 * named by `data-node-id`, its mark `graph-node-circle`, its name a `text`).
 * Whole literals, for Tailwind's class scanner (no underscores in a node id:
 * Tailwind reads `_` as a space); stage.test.ts holds every node id and
 * course id in them to the sample semester's fixtures.
 */

/** Every name with a paper halo, so a link's arrowhead passes behind the
 *  word, not over it. */
export const LABEL_HALO =
  '[&_[data-testid=graph-node]_text]:[paint-order:stroke] [&_[data-testid=graph-node]_text]:[stroke:var(--color-bg-panel)] [&_[data-testid=graph-node]_text]:[stroke-width:6px] [&_[data-testid=graph-node]_text]:[stroke-linejoin:round]';

/** The app's zoom stack is not drawn: the scroll drives the camera, and the
 *  course buttons zoom. */
export const NO_ZOOM_STACK = '[&_[data-testid=graph-zoom-controls]]:hidden';

/** Each course hub's mark at half size, scaled about its own centre, and
 *  toned back, once the picture is about one course (the lane's
 *  `data-hubs="down"`): the hub anchors its course; the followed concept is
 *  the picture's subject, and the darkest mark in it. With the whole
 *  semester in the frame (the act's last picture, handed on) the hubs are
 *  drawn full size, as the act draws them, and shrink as the camera eases
 *  onto MA 242. */
export const HUB_DOWN =
  'data-[hubs=down]:[&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:scale-[0.5] data-[hubs=down]:[&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:opacity-55 [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:[transform-box:fill-box] [&_[data-node-id^=subject]_[data-testid=graph-node-circle]]:origin-center';

/** No arrowheads: a link ends under the name's paper halo or at the node,
 *  never with a head against a name or the followed concept's ring (the
 *  app aims each head at the node's rim, not the ring or the name beneath
 *  it). The landing never explains a link's direction. */
export const NO_ARROWS = '[&_[data-testid=graph-edge]]:[marker-end:none]';

/** The followed concept's name is always drawn, even with the whole
 *  semester in the frame, where the app fades concept names out. */
export const LEAD_NAME = '[&_[data-node-id="sample-ma242:Eigenvalues"]_text]:!opacity-100';

/** While the camera is on one course, the other courses leave the picture
 *  (the app only fades them; faded, they sit cut at the frame's edge). Keyed
 *  on the lane's `data-course`; they fade out as the camera moves. */
export const FADED_COURSES =
  'data-[course=sample-cs112]:[&_[data-testid=graph-node]:not([data-node-id*=sample-cs112])]:!opacity-0 data-[course=sample-ma242]:[&_[data-testid=graph-node]:not([data-node-id*=sample-ma242])]:!opacity-0 data-[course=sample-stat101]:[&_[data-testid=graph-node]:not([data-node-id*=sample-stat101])]:!opacity-0';

/** The camera on MA 242 comes a step closer than the app's zoom-to-course
 *  (which keeps a wide margin round the course's planned box): the drawing
 *  scaled about the lane's centre, where that zoom centres the course, as
 *  the camera eases, so the course fills the lane and its names read at
 *  15 px and up. */
export const CAMERA_CLOSER =
  '[&_svg[role=img]]:[transition:scale_700ms_var(--ease-out)] data-[course=sample-ma242]:[&_svg[role=img]]:scale-[1.2]';

/** The whole semester, before the camera moves (the lane's `data-wide`),
 *  drawn a step larger about the lane's centre, so its three courses fill
 *  the frame the act's map has just moved into, still at the app's zoomed-
 *  out opening (concept names faded, as there). */
export const SEMESTER_CLOSER = 'data-[wide]:[&_svg[role=img]]:scale-[1.25]';

/** Changes that are seen: a node's fade (the course focus), a mark's
 *  colour (Grow's change), a hub toning back as the camera lands. */
export const EASED =
  '[&_[data-testid=graph-node]]:![transition:opacity_520ms_var(--ease-out)] [&_[data-testid=graph-node-circle]]:[transition:fill_700ms_var(--ease-out),scale_700ms_var(--ease-out),opacity_700ms_var(--ease-out)] [&_[data-testid=graph-node-highlight]]:[transition:scale_700ms_var(--ease-out)] [&_[data-testid=graph-node]_text]:[transition:translate_700ms_var(--ease-out)]';
/** A change that must cut (Grow straight back to Map): nothing eases. */
export const CUT = '[&_[data-testid=graph-node]]:![transition:none]';
/** The camera and every presentation change cut (Map while the act's card
 *  is over it: a reader coming back from a later step finds the semester
 *  already at rest, never mid-move under the card). */
export const STILL =
  '[&_svg[role=img]]:![transition:none] [&_[data-testid=graph-node]]:![transition:none] [&_[data-testid=graph-node-circle]]:![transition:none] [&_[data-testid=graph-node-highlight]]:![transition:none] [&_[data-testid=graph-node]_text]:![transition:none]';

/** What the literals name, for the test to hold to the fixtures. */
export const NAMED = {
  concept: 'sample-ma242:Eigenvalues',
  courses: ['sample-cs112', 'sample-ma242', 'sample-stat101'],
} as const;

/** On a phone the map's key keeps its five entries on two balanced rows
 *  (on MapKey's root: its tier key is the only button holding a span). */
export const PHONE_KEY = 'max-sm:[&>div>button>span]:gap-x-3 max-sm:[&>div>button>span]:max-w-[250px]';
