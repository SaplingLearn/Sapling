/*
 * Keeps the landing tree inside the room the page gives it. Each tree is
 * random (some grow wide, some tall) and the original camera keeps re-framing
 * it while it grows, so the fit is measured, not guessed: every frame the
 * tree is projected through the ORIGINAL camera (no offset), and the window
 * onto that view is scaled and moved so that
 *
 *   - the ground under the tree stands on one fixed line (it never rises or
 *     sinks while the tree grows or the camera settles),
 *   - the crown's top sits on the line the page asks for (`rise`) and never
 *     passes the one it forbids (`top`), and
 *   - no branch reaches past the window's edges, nor — below the line where
 *     the page's side copy starts — past that copy's inner edges.
 *
 * Every measure is taken around the axis the camera orbits rather than from
 * where a branch happens to be this frame: a point r from the axis is
 * followed round its whole circle (it swings nearer the camera, where it
 * draws higher or lower and narrower, and out to the side, where it draws
 * widest). The turntable therefore never changes the fit, and the tree never
 * pulses as it turns. The 3D framing itself is never touched (a camera view
 * offset). That axis is the middle of the tree's footprint, not its trunk
 * (footprint.ts): these trees lean, and round the trunk the crown would
 * swing from side to side of its room as it turned.
 *
 * That fit is only the limit. Followed exactly it makes a poor camera: the
 * tree races to its full size in its last second or two, so the picture
 * would lurch out with it. Instead the zoom is one written move with the
 * limit as its ceiling — a close view of the sapling, then a single long
 * eased pull-back that starts early and ends on the framing the grown tree
 * needs, with only a small, slow correction once it has. (It can end there
 * because the tree never outgrows its final size: scene.ts runs the curl
 * during the growth.) The zoom is held in "how large the tree is drawn"
 * (scale over the original camera's distance), so the original camera's own
 * approach and glide change the perspective but never the size; and it runs
 * on a critically damped spring, so its speed never steps.
 */
import * as THREE from 'three';
import type { TreeEngine } from './engine';

/** The ground line is never lower than this: ground left visible under the
 *  trunk base, as a fraction of the height. */
const GROUND_FRACTION = 0.16;
/** A grown tree's height over its widest half-width, a little generous. With
 *  the width as the limit, the ground line is raised to where a tree of this
 *  shape reaches the top line, so a narrow screen doesn't leave the tree
 *  low under a tall gap. */
const TREE_ASPECT = 1.25;
/** Width always kept clear at the window's own edges, as a fraction. */
const EDGE_PAD = 0.03;
/** Leaves reach past the segment they hang on, and sway: room for them, as a
 *  fraction of the height and in world units. */
const LEAF_PAD = 0.03;
const LEAF_REACH = 0.12;
/** Once settled, the picture is drawn at most this much larger than the
 *  original (so a small tree still reaches the top line), and at no time
 *  smaller than MIN_SCALE. */
const MAX_SCALE = 1.3;
const MIN_SCALE = 0.45;
/** No fit is ever looked for above this scale. */
const SCALE_BOUND = 6;

// ── The zoom ──────────────────────────────────────────────────────────────
/** The original camera's distance from the trunk once it has settled; zoom
 *  levels are scales at this distance. */
const SETTLED_DISTANCE = 8.5;
/** The sapling is shown this much closer than the settled limit allows. */
const CLOSE_UP = 1.35;
/** The sapling is watched from this many times closer than the grown tree;
 *  the pull-back between the two is the eased move. Kept modest (it is about
 *  the original camera's own retreat), so the tree fills its room steadily
 *  as it grows and the camera never has far to go. */
const PULL_BACK = 1.45;
/** The pull-back runs from this much of the tree's segments (its first
 *  three) to all of them. The count doubles at a steady pace, so its
 *  logarithm is the clock; segments arrive in bursts, so the clock is
 *  followed with a short lag rather than read raw. */
const SAPLING_FILL = 0.002;
const CLOCK_TIME = 0.35;
/** A grown tree: its outline as [height above the trunk base, reach from
 *  the axis], world units. The middle of sixteen measured (they stand
 *  1.5–2.9 tall and reach 1.6–2.4 from the middle of their footprint, a
 *  median 1.9, widest half-way up; round the trunk it was 2.3). The
 *  pull-back is aimed at this outline from its first frame, because the tree
 *  in front of it says nothing reliable about its final size until late. */
const GROWN: readonly (readonly [number, number])[] = [
  [0.6, 1.05], [1.0, 1.75], [1.4, 1.88], [1.8, 1.72], [2.2, 1.3], [2.35, 0.8],
];
/** Through the second half of the growth the tree's own limit says where it
 *  will end: about (1 + GROWTH_LEFT × the clock still to run) times its
 *  final framing. The aim moves from the outline to that between these two
 *  points on the clock, slowly, so a tree smaller or larger than the outline
 *  is allowed for long before it has finished. */
const GROWTH_LEFT = 1;
const OWN_FROM = 0.5;
const OWN_FULL = 0.9;
/** How much of its room the tree is given once settled, and at most while
 *  it grows (a little less: the limit moves in steps then).
 *
 *  A branch tip advances about 0.6 units a second at most, so a 2-unit reach
 *  can shrink the limit by some 30% a second. The spring trails a falling
 *  target by (its time × that rate); LOOK_AHEAD reads the limit that far
 *  ahead to cancel it, and from GROWING_ROOM to URGENT_ROOM the spring
 *  stiffens, so the zoom gives way through the spring and never has to be
 *  stopped dead. */
const SETTLED_ROOM = 0.97;
const GROWING_ROOM = 0.94;
const URGENT_ROOM = 0.985;
/** Every time below is for the original's pace; createViewFit divides them
 *  by the tempo the scene runs at, so the camera stays as far ahead of a
 *  faster-growing tree.
 *
 *  Spring times, seconds: following the pull-back; settling in on the grown
 *  tree (slow: it is the last move the visitor sees); giving way when the
 *  grown tree spreads; and giving way urgently. */
const FOLLOW_TIME = 0.3;
const SETTLE_TIME = 2.4;
const GIVE_WAY_TIME = 0.45;
const URGENT_TIME = 0.12;
/** While the tree grows the limit is read this far ahead, along its own
 *  smoothed speed, so the zoom starts giving way before the tree arrives. */
const LOOK_AHEAD = 0.3;
const TREND_TIME = 0.4;

/** Where round its circle a point is tested against the side limits, from
 *  in front of the trunk (0°) to behind it (180°); the two sides mirror. It
 *  looks widest near 70°, between two of these, hence the small allowance. */
const SWING = [30, 60, 90, 120, 150].map(d => {
  const a = THREE.MathUtils.degToRad(d);
  return [Math.cos(a), Math.sin(a)] as const;
});
const SWING_ALLOWANCE = 1.03;

/** The room the page leaves the tree, in fractions of the container (0 = its
 *  top edge). */
export interface TreeFrame {
  /** Where the crown's top should stand, seen side-on. A branch swinging
   *  toward the camera may rise above it. */
  rise: number;
  /** The line nothing may pass, wherever it swings. */
  top: number;
  /** Width kept clear at each side for the page's copy... */
  side: number;
  /** ...from this line down. Above it only the window's edges limit the tree. */
  sideFrom: number;
  /** Where the trunk base stands. Left out, the fit picks: as low as the
   *  ground margin allows, higher where the width is what limits the tree. */
  ground?: number;
  /** The part of the width that is the tree's (the whole of it when left
   *  out). The trunk stands in its middle and no branch leaves it; `side` is
   *  measured in from these edges. */
  left?: number;
  right?: number;
  /** How much larger than the original the settled picture may be drawn
   *  (MAX_SCALE when left out). A container much shorter than the window
   *  needs more: the original sizes the tree by the container's height. */
  maxScale?: number;
  /** Where the page's copy stands, as boxes in fractions of the container.
   *  The fit doesn't use them (the lines above already keep the tree off the
   *  copy); the scene keeps its floating dots out of them. */
  clear?: readonly { x: number; y: number; w: number; h: number }[];
}

export interface ViewFit {
  /** The room to fit; null = the original, unfitted view. */
  setFrame(frame: TreeFrame | null): void;
  /** The upright line the camera orbits (world x and z): the middle of the
   *  tree's footprint. The trunk's own line until it is given. */
  setAxis(x: number, z: number): void;
  /** Re-fits for a `vw`×`vh` view. `dt` eases toward the fit; null snaps to
   *  it. `finished` says the tree has its final shape and all its leaves:
   *  until then the last correction waits. */
  update(vw: number, vh: number, dt: number | null, finished: boolean): void;
  /** How much larger than the original the picture is drawn right now. */
  readonly scale: number;
  /** How much larger than the original a dot is drawn right now: at the size
   *  it will have once the tree is grown and framed, whatever the zoom. The
   *  close view of the sapling magnifies the tree, never its dots. */
  readonly dots: number;
  /** The box the tree fills on screen this frame (as it is seen now, not
   *  wherever it swings): its centre and half-size as fractions of the view.
   *  Null before a fit. */
  readonly tree: { cx: number; cy: number; rx: number; ry: number } | null;
}

/** The growth clock: 0 at the sapling (SAPLING_FILL of its segments), 1
 *  full-grown, and even in time between, because the count of segments
 *  doubles at a steady pace. */
export function growthClock(fill: number): number {
  if (fill >= 1) return 1;
  return fill <= SAPLING_FILL ? 0 : 1 - Math.log(fill) / Math.log(SAPLING_FILL);
}

/** Half the width of the tree's part of the container. */
const halfOf = (f: TreeFrame) => ((f.right ?? 1) - (f.left ?? 0)) / 2;

/** `tempo`: how much faster than the original the tree grows. */
export function createViewFit(camera: THREE.PerspectiveCamera, engine: TreeEngine, tempo = 1): ViewFit {
  const followTime = FOLLOW_TIME / tempo;
  const settleTime = SETTLE_TIME / tempo;
  const giveWayTime = GIVE_WAY_TIME / tempo;
  const urgentTime = URGENT_TIME / tempo;
  const lookAhead = LOOK_AHEAD / tempo;
  const trendTime = TREND_TIME / tempo;
  const clockTime = CLOCK_TIME / tempo;
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let frame: TreeFrame | null = null;
  let axis: { x: number; z: number } | null = null;
  let scale = 1;
  let dots = 1;
  let fitted = false;
  // The zoom (scale over the original camera's distance from the trunk) and
  // its speed.
  let zoom = 0;
  let zoomSpeed = 0;
  /** The growth clock, 0 at the sapling to 1 full-grown, as followed. */
  let clock = 0;
  /** The limit last frame, and its smoothed speed. */
  let lastLimit = 0;
  let trend = 0;
  /** The original camera's distance from the foot of the axis, into the view. */
  let distance = 1;

  // In fractions of the original view (0 = its top edge):
  /** The foot of the axis: the point of the ground the tree turns about. It
   *  is on the axis, so it has one place. */
  let base = 0;
  /** The crown's top seen side-on, and at its highest anywhere on its swing. */
  let crown = 0;
  let peak = 0;
  // Where the tree is this frame, as seen (not round its circle): how far it
  // reaches left and right of the centre line, as fractions of the width,
  // and its highest point.
  let seenLeft = 0;
  let seenRight = 0;
  let seenTop = 0;
  // The branches wide enough to ever meet a side limit, at each SWING angle:
  // how high they draw there, and how far from the centre line.
  let swingY = new Float32Array(4096);
  let swingX = new Float32Array(4096);
  let swings = 0;

  /** Measures the tree for frame `f`; false before there is one. */
  const measure = (f: TreeFrame, what: 'tree' | 'grown'): boolean => {
    const root = engine.branches[0]?.segments[0];
    if (!root) return false;
    camera.updateMatrixWorld();
    const view = camera.matrixWorldInverse;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const across = tanHalf * camera.aspect * 2;
    // The camera looks down by α. A step u along the ground away from it
    // moves a point by (u·sin α) up the view and (u·cos α) into it.
    camera.getWorldDirection(dir);
    const sin = -dir.y;
    const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
    const rx = axis?.x ?? root.position.x, rz = axis?.z ?? root.position.z;
    const at = (y: number, depth: number) => 0.5 - y / (depth * 2 * tanHalf);
    // Narrower than this at the largest scale, a point can meet no limit.
    const slim = (halfOf(f) - Math.max(f.side, EDGE_PAD)) / SCALE_BOUND;

    v.set(rx, root.position.y, rz).applyMatrix4(view);
    distance = Math.max(0.5, -v.z);
    base = at(v.y, distance);
    crown = base;
    peak = base;
    swings = 0;
    /** A point at world height `y`, `r` from the axis. */
    const add = (y: number, r: number) => {
      // The point's place on the axis, in view space.
      v.set(rx, y, rz).applyMatrix4(view);
      const depth = Math.max(0.5, -v.z);
      const reach = Math.min(r, depth * 0.8);
      crown = Math.min(crown, at(v.y, depth));
      peak = Math.min(peak, at(v.y - reach * sin, depth - reach * cos), at(v.y + reach * sin, depth + reach * cos));
      // Sideways it looks widest part-way round: r / √(depth² − r²).
      if (reach / Math.sqrt(depth * depth - reach * reach) / across <= slim) return;
      if (swings + SWING.length > swingY.length) {
        const y = new Float32Array(swingY.length * 2), x = new Float32Array(swingY.length * 2);
        y.set(swingY);
        x.set(swingX);
        swingY = y;
        swingX = x;
      }
      for (const [c, s] of SWING) {
        const d = depth - reach * c * cos;
        swingY[swings] = at(v.y - reach * c * sin, d);
        swingX[swings] = (reach * s / d / across) * SWING_ALLOWANCE;
        swings++;
      }
    };
    if (what === 'grown') {
      for (const [height, reach] of GROWN) add(root.position.y + height, reach);
      return true;
    }
    const from = (p: THREE.Vector3) => Math.hypot(p.x - rx, p.z - rz);
    seenLeft = 0;
    seenRight = 0;
    seenTop = base;
    const see = (p: THREE.Vector3) => {
      v.copy(p).applyMatrix4(view);
      const depth = Math.max(0.5, -v.z);
      const x = v.x / (depth * across);
      seenLeft = Math.min(seenLeft, x);
      seenRight = Math.max(seenRight, x);
      seenTop = Math.min(seenTop, at(v.y, depth));
    };
    for (const b of engine.branches) {
      for (const seg of b.segments) {
        add(seg.position.y, from(seg.position) + seg.radius);
        see(seg.position);
      }
    }
    for (const leaf of engine.leaves) {
      add(leaf.position.y, from(leaf.position) + LEAF_REACH);
      see(leaf.position);
    }
    return true;
  };

  /** True when, drawn at scale `s` with the base on `floor`, no branch passes
   *  its side limit anywhere on its swing. */
  const clears = (s: number, floor: number, f: TreeFrame): boolean => {
    const edge = halfOf(f) - EDGE_PAD;
    const side = Math.max(0, halfOf(f) - Math.max(f.side, EDGE_PAD));
    for (let i = 0; i < swings; i++) {
      const y = floor - (base - swingY[i]) * s;
      const limit = y >= f.sideFrom ? side : edge;
      if (swingX[i] * s > limit) return false;
    }
    return true;
  };

  /** The largest scale that stands the crown on `rise`, keeps everything
   *  under `top` and every branch inside its side limit. `floor` is a
   *  fraction of the height. With `rise` set to `top` it is the hard limit
   *  alone: nothing passes a line, wherever the crown stands. */
  const solve = (floor: number, f: TreeFrame, rise: number): number => {
    const under = (line: number, treeTop: number) => {
      const span = base - (treeTop - LEAF_PAD);
      return span > 1e-4 ? (floor - line) / span : SCALE_BOUND;
    };
    let s = Math.min(SCALE_BOUND, under(rise, crown), under(f.top, peak));
    if (s <= MIN_SCALE || clears(s, floor, f)) return Math.max(MIN_SCALE, s);
    // Step down to the first scale that clears, then close in on the edge.
    // (Not a plain bisection from the top: shrinking also lowers the crown
    // into the side copy's band, so "clears" is not monotonic far from it.)
    let bad = s;
    while (s > MIN_SCALE && !clears(s, floor, f)) {
      bad = s;
      s *= 0.97;
    }
    if (s <= MIN_SCALE) return MIN_SCALE;
    for (let i = 0; i < 6; i++) {
      const mid = (s + bad) / 2;
      if (clears(mid, floor, f)) s = mid;
      else bad = mid;
    }
    return s;
  };

  let tree: ViewFit['tree'] = null;

  return {
    get scale() {
      return scale;
    },
    get dots() {
      return dots;
    },
    get tree() {
      return tree;
    },
    setFrame(next) {
      frame = next;
    },
    setAxis(x, z) {
      axis = { x, z };
    },
    update(vw, vh, dt, finished) {
      camera.aspect = vw / Math.max(1, vh);
      if (!frame || !engine.branches[0]?.segments[0]) {
        scale = 1;
        dots = 1;
        tree = null;
        camera.clearViewOffset();
        camera.updateProjectionMatrix();
        return;
      }
      // The ground line depends on the layout alone, never on the tree. The
      // crown's own room is the side copy's when that starts above the crown,
      // the window's otherwise.
      const room = halfOf(frame) - (frame.sideFrom <= frame.rise ? Math.max(frame.side, EDGE_PAD) : EDGE_PAD);
      const floor = Math.min(
        1 - GROUND_FRACTION,
        frame.ground ?? frame.rise + Math.max(0, room) * (vw / vh) * TREE_ASPECT,
      );
      // Limits, as zooms. First the zoom that fits a typical grown tree,
      // then the largest the tree in front of us may be drawn right now
      // without passing a line (`hard`), and with its crown standing where
      // the page asks (`soft`, the same thing when the two lines are one).
      measure(frame, 'grown');
      const typical = solve(floor, frame, frame.rise) / distance;
      measure(frame, 'tree');
      const hard = solve(floor, frame, frame.top) / distance;
      const soft = frame.rise === frame.top ? hard : solve(floor, frame, frame.rise) / distance;
      const settled = (frame.maxScale ?? MAX_SCALE) / SETTLED_DISTANCE;
      const fill = engine.sizeFill;
      let target: number;
      let time: number;
      /** The zoom the tree is heading for: where its dots are sized. */
      let aim: number;
      if (finished) {
        // Finished: the last small correction, slow; faster if it has to
        // give way.
        target = Math.min(settled, SETTLED_ROOM * soft);
        aim = target;
        time = target < zoom ? giveWayTime : settleTime;
      } else {
        // Growing: the pull-back, eased along the growth's own clock from a
        // close view of the sapling to the framing the tree will end on, and
        // held there while the last leaves come out.
        const u = growthClock(fill);
        clock = dt === null ? u : clock + (u - clock) * (1 - Math.exp(-dt / clockTime));
        // Fastest first, then slowing to a stop: a young tree gains size
        // quickest (it is two thirds of its final size half-way through).
        const eased = 1 - (1 - clock) * (1 - clock);
        const closest = settled * (CLOSE_UP + (1 - CLOSE_UP) * eased);
        // That framing: the typical tree's at first, this tree's own as it
        // nears full size and its limit starts to mean something.
        const trust = Math.min(1, Math.max(0, (clock - OWN_FROM) / (OWN_FULL - OWN_FROM)));
        const own = soft / (1 + GROWTH_LEFT * (1 - clock));
        const end = typical + (own - typical) * trust * trust * (3 - 2 * trust);
        // Where the limit is heading. It falls in steps as branches arrive,
        // so its speed is smoothed, and only a falling limit is anticipated.
        if (dt !== null && dt > 0 && lastLimit > 0) {
          trend += ((soft - lastLimit) / dt - trend) * (1 - Math.exp(-dt / trendTime));
        }
        const ahead = Math.max(0.5 * soft, soft + Math.min(0, trend) * lookAhead);
        target = Math.min(closest, SETTLED_ROOM * end * (PULL_BACK + (1 - PULL_BACK) * eased), GROWING_ROOM * ahead);
        aim = Math.min(settled, SETTLED_ROOM * end);
        // Out promptly, back in slowly: when the tree stops growing the
        // look-ahead lets go of the room it was keeping, and taking that
        // back at the follow's pace would be a lurch inward.
        time = target < zoom ? followTime : settleTime;
      }
      lastLimit = soft;
      if (dt === null || !fitted) {
        zoom = Math.min(target, hard);
        zoomSpeed = 0;
        fitted = true;
      } else {
        // Running out of room while asked to give way: the same spring,
        // stiffening as the room runs out (never switched), so the zoom
        // yields in time and its speed still never steps.
        if (target < zoom) {
          const pressure = Math.min(1, Math.max(0, (zoom / hard - GROWING_ROOM) / (URGENT_ROOM - GROWING_ROOM)));
          time += (urgentTime - time) * pressure * pressure * (3 - 2 * pressure);
        }
        // Critically damped spring (Game Programming Gems 4, 1.10).
        const omega = 2 / time;
        const x = omega * dt;
        const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const change = zoom - target;
        const push = (zoomSpeed + omega * change) * dt;
        zoomSpeed = (zoomSpeed - omega * push) * decay;
        zoom = target + (change + push) * decay;
        // The spring only ever asks; the limit decides.
        if (zoom > hard) {
          zoom = hard;
          zoomSpeed = Math.min(zoomSpeed, 0);
        }
      }
      scale = Math.max(MIN_SCALE, zoom * distance);
      // A dot's size on screen goes with its world size over the camera's
      // distance, times the scale: sized at the aim's scale for this distance
      // it stays one size while the camera approaches and the zoom pulls back.
      dots = Math.max(MIN_SCALE, Math.min(aim, zoom) * distance);
      // A view offset maps the full view to pixels 1:1, so a full view smaller
      // than the window draws everything smaller (the window reaches past it).
      // Only the zoom eases: the offset is exact every frame, so the base
      // stays on the ground line while the original camera moves.
      // The trunk (the view's centre line) stands in the middle of its part.
      const fullW = vw * scale, fullH = vh * scale;
      const trunk = ((frame.left ?? 0) + (frame.right ?? 1)) / 2;
      // The tree as seen: from its highest point down to the foot of the trunk.
      const top = floor - (base - seenTop) * scale;
      const left = trunk + seenLeft * scale, right = trunk + seenRight * scale;
      tree = { cx: (left + right) / 2, cy: (top + floor) / 2, rx: (right - left) / 2, ry: (floor - top) / 2 };
      camera.setViewOffset(fullW, fullH, fullW / 2 - trunk * vw, (base * scale - floor) * vh, vw, vh);
      camera.updateProjectionMatrix();
    },
  };
}
