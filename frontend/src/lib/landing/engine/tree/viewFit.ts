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
 * would lurch out with it, and a camera that guesses ahead of a random tree
 * guesses wrong (it pulled back past the grown tree's framing, then crept
 * back in, by a different amount on every visit). So the scene grows the
 * same tree ahead, unseen, from the same seed (growth.ts), and hands its
 * grown shape over before the growth starts (`setPlan`). The zoom is then
 * one written move that is known in advance: a close view of the sapling,
 * then a single eased pull-back that lands on the grown tree's own framing,
 * seen from where the camera will settle, the moment the tree reaches its
 * full size, and holds it from there (through the bloom, the glide and the
 * turntable). The live limit stays the ceiling, never reached in practice.
 * The zoom is held in "how large the tree is drawn" (scale over the original
 * camera's distance), so the original camera's own approach and glide change
 * the perspective but never the size; and it runs on a critically damped
 * spring, so its speed never steps (a layout change eases the same way).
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
/** How much of its room the grown tree is given. */
const SETTLED_ROOM = 0.97;
/** From this share of the live limit the spring stiffens toward URGENT_TIME
 *  when it has to give way, reaching it at URGENT_ROOM. */
const GROWING_ROOM = 0.94;
const URGENT_ROOM = 0.985;
/** Every time below is for the original's pace; createViewFit divides them
 *  by the tempo the scene runs at.
 *
 *  Spring times, seconds: following the pull-back; settling on a new
 *  framing (a layout change, slow); giving way to a smaller one; and giving
 *  way urgently. */
const FOLLOW_TIME = 0.3;
const SETTLE_TIME = 2.4;
const GIVE_WAY_TIME = 0.45;
const URGENT_TIME = 0.12;
/** A spring easing onto the move hands back to it within this share of the
 *  zoom, moving at most this share of it a second. */
const RESUME = 1e-4;
const RESUME_SPEED = 0.01;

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

/** What the fit reads of a tree: where its segments and leaves are. */
export interface TreeShape {
  readonly branches: readonly { readonly segments: readonly { readonly position: THREE.Vector3; readonly radius: number }[] }[];
  readonly leaves: readonly { readonly position: THREE.Vector3 }[];
}

/** A tree as one camera sees it, every point followed round its whole swing:
 *  all the fit solves with. In fractions of the original view's height (0 =
 *  its top edge), sideways reaches too, so one sight holds for any window
 *  shape (they are divided by its width over height when solved). */
export interface Sight {
  /** The original camera's distance from the foot of the axis, into the view. */
  distance: number;
  /** The foot of the axis: the point of the ground the tree turns about. It
   *  is on the axis, so it has one place. */
  base: number;
  /** The crown's top seen side-on, and at its highest anywhere on its swing. */
  crown: number;
  peak: number;
  /** The branches wide enough to ever meet a side limit, at each SWING angle:
   *  how high they draw there, and how far from the centre line. */
  swingY: Float32Array;
  swingW: Float32Array;
  swings: number;
}

/** One moment of the growth ahead: seconds into it, and the tree as the
 *  camera will see it then. */
export interface PlanSample {
  time: number;
  sight: Sight;
}

/** The growth ahead of the one in view: the same seed grown to the end
 *  (plan.ts). */
export interface GrowthPlan {
  /** The grown tree. */
  engine: TreeShape;
  /** The tree as the camera will see it, from the sapling until the camera
   *  has settled with the tree finished. The zoom's move is planned under
   *  every one, so the live limit never has to stop it. */
  samples: readonly PlanSample[];
  /** Seconds of growth until it reached full size: the pull-back lands then. */
  end: number;
}

export interface ViewFit {
  /** The room to fit; null = the original, unfitted view. */
  setFrame(frame: TreeFrame | null): void;
  /** Where the growth ends. Until it is given the framing is the tree in
   *  front of the camera, as it stands. */
  setPlan(plan: GrowthPlan): void;
  /** The upright line the camera orbits (world x and z): the middle of the
   *  tree's footprint. The trunk's own line until it is given. */
  setAxis(x: number, z: number): void;
  /** Re-fits for a `vw`×`vh` view, `time` seconds into the growth. `dt`
   *  eases toward the fit; null snaps to it. */
  update(vw: number, vh: number, dt: number | null, time: number): void;
  /** How much larger than the original the picture is drawn right now. */
  readonly scale: number;
  /** How large the tree is drawn, whatever the camera's distance: the scale
   *  over the original camera's distance from the foot of the axis. */
  readonly zoom: number;
  /** How much larger than the original a dot is drawn right now: at the size
   *  it will have once the tree is grown and framed, whatever the zoom. The
   *  close view of the sapling magnifies the tree, never its dots. */
  readonly dots: number;
  /** The box the tree fills on screen this frame (as it is seen now, not
   *  wherever it swings): its centre and half-size as fractions of the view.
   *  Null before a fit. */
  readonly tree: { cx: number; cy: number; rx: number; ry: number } | null;
  /** Where the grown tree stands in the window, as fractions of the view:
   *  the trunk's line across, and the middle between the ground line and
   *  the crown's top once grown and framed. It holds still while the tree
   *  grows and turns (the layout and the plan alone decide it), so a move
   *  that follows it never shakes (the hero's departure). Null before a fit. */
  readonly home: { cx: number; cy: number } | null;
}

/** The share of the tree's segments it has as a sapling: the growth clock's
 *  zero. The count doubles at a steady pace, so its logarithm is a clock. */
const SAPLING_FILL = 0.002;

/** The growth clock: 0 at the sapling (SAPLING_FILL of its segments), 1
 *  full-grown, and even in time between, because the count of segments
 *  doubles at a steady pace. */
export function growthClock(fill: number): number {
  if (fill >= 1) return 1;
  return fill <= SAPLING_FILL ? 0 : 1 - Math.log(fill) / Math.log(SAPLING_FILL);
}

/** Half the width of the tree's part of the container. */
const halfOf = (f: TreeFrame) => ((f.right ?? 1) - (f.left ?? 0)) / 2;

const v = new THREE.Vector3();
const dir = new THREE.Vector3();

const emptySight = (): Sight => ({
  distance: 1,
  base: 0,
  crown: 0,
  peak: 0,
  swingY: new Float32Array(4096),
  swingW: new Float32Array(4096),
  swings: 0,
});

/** Measures `eng` as `cam` sees it (no view offset), turning about `axis`
 *  (world x and z; the trunk's own line when null), into `out`; false before
 *  there is a tree. A branch too slim ever to meet a side limit (its reach
 *  over the view's height at most `slim`) is left out of the swings. `see`
 *  is shown every point where it stands. */
function measure(
  out: Sight,
  cam: THREE.PerspectiveCamera,
  eng: TreeShape,
  axis: { x: number; z: number } | null,
  slim: number,
  see?: (p: THREE.Vector3) => void,
): boolean {
  const root = eng.branches[0]?.segments[0];
  if (!root) return false;
  cam.updateMatrixWorld();
  const matrix = cam.matrixWorldInverse;
  const tall = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * 2;
  // The camera looks down by α. A step u along the ground away from it
  // moves a point by (u·sin α) up the view and (u·cos α) into it.
  cam.getWorldDirection(dir);
  const sin = -dir.y;
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
  const rx = axis?.x ?? root.position.x, rz = axis?.z ?? root.position.z;
  const at = (y: number, depth: number) => 0.5 - y / (depth * tall);

  v.set(rx, root.position.y, rz).applyMatrix4(matrix);
  out.distance = Math.max(0.5, -v.z);
  out.base = at(v.y, out.distance);
  out.crown = out.base;
  out.peak = out.base;
  out.swings = 0;
  /** A point at world height `y`, `r` from the axis. */
  const add = (y: number, r: number) => {
    // The point's place on the axis, in view space.
    v.set(rx, y, rz).applyMatrix4(matrix);
    const depth = Math.max(0.5, -v.z);
    const reach = Math.min(r, depth * 0.8);
    out.crown = Math.min(out.crown, at(v.y, depth));
    out.peak = Math.min(out.peak, at(v.y - reach * sin, depth - reach * cos), at(v.y + reach * sin, depth + reach * cos));
    // Sideways it looks widest part-way round: r / √(depth² − r²).
    if (reach / Math.sqrt(depth * depth - reach * reach) / tall <= slim) return;
    if (out.swings + SWING.length > out.swingY.length) {
      const y = new Float32Array(out.swingY.length * 2), w = new Float32Array(out.swingY.length * 2);
      y.set(out.swingY);
      w.set(out.swingW);
      out.swingY = y;
      out.swingW = w;
    }
    for (const [c, s] of SWING) {
      const d = depth - reach * c * cos;
      out.swingY[out.swings] = at(v.y - reach * c * sin, d);
      out.swingW[out.swings] = (reach * s / d / tall) * SWING_ALLOWANCE;
      out.swings++;
    }
  };
  const from = (p: THREE.Vector3) => Math.hypot(p.x - rx, p.z - rz);
  for (const b of eng.branches) {
    for (const seg of b.segments) {
      add(seg.position.y, from(seg.position) + seg.radius);
      see?.(seg.position);
    }
  }
  for (const leaf of eng.leaves) {
    add(leaf.position.y, from(leaf.position) + LEAF_REACH);
    see?.(leaf.position);
  }
  return true;
}

/** Rows a kept sight's swing points are sorted into: each is moved down to
 *  the bottom of its row, where the side limit is the same or tighter. */
const ROWS = 128;

/** `s` cut to the swing points that can bind (one that draws higher and no
 *  wider than another never passes a side limit the other clears), copied
 *  out to keep. */
function keepBinding(s: Sight): Sight {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < s.swings; i++) {
    lo = Math.min(lo, s.swingY[i]);
    hi = Math.max(hi, s.swingY[i]);
  }
  const row = (hi - lo) / ROWS || 1;
  const widest = new Float32Array(ROWS).fill(-1);
  for (let i = 0; i < s.swings; i++) {
    const r = Math.min(ROWS - 1, Math.floor((s.swingY[i] - lo) / row));
    widest[r] = Math.max(widest[r], s.swingW[i]);
  }
  const ys: number[] = [], ws: number[] = [];
  let most = -1;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (widest[r] <= most) continue;
    most = widest[r];
    ys.push(lo + (r + 1) * row);
    ws.push(most);
  }
  return { ...s, swingY: Float32Array.from(ys), swingW: Float32Array.from(ws), swings: ys.length };
}

const scratch = emptySight();

/** The tree as `cam` sees it, turning about `axis`, cut down to keep (a
 *  plan's sample); null before there is a tree. */
export function sightOf(cam: THREE.PerspectiveCamera, eng: TreeShape, axis: { x: number; z: number }): Sight | null {
  return measure(scratch, cam, eng, axis, 0) ? keepBinding(scratch) : null;
}

/** True when, drawn at scale `s` with the base on `floor`, no branch of
 *  `at` passes its side limit anywhere on its swing, in a window `aspect`
 *  times as wide as it is tall. */
function clears(at: Sight, s: number, floor: number, f: TreeFrame, aspect: number): boolean {
  const edge = halfOf(f) - EDGE_PAD;
  const side = Math.max(0, halfOf(f) - Math.max(f.side, EDGE_PAD));
  for (let i = 0; i < at.swings; i++) {
    const y = floor - (at.base - at.swingY[i]) * s;
    const limit = y >= f.sideFrom ? side : edge;
    if ((at.swingW[i] / aspect) * s > limit) return false;
  }
  return true;
}

/** The largest scale that stands `at`'s crown on `rise`, keeps everything
 *  under `top` and every branch inside its side limit. `floor` is a
 *  fraction of the height. With `rise` set to `top` it is the hard limit
 *  alone: nothing passes a line, wherever the crown stands. */
function solve(at: Sight, floor: number, f: TreeFrame, rise: number, aspect: number): number {
  const under = (line: number, treeTop: number) => {
    const span = at.base - (treeTop - LEAF_PAD);
    return span > 1e-4 ? (floor - line) / span : SCALE_BOUND;
  };
  let s = Math.min(SCALE_BOUND, under(rise, at.crown), under(f.top, at.peak));
  if (s <= MIN_SCALE || clears(at, s, floor, f, aspect)) return Math.max(MIN_SCALE, s);
  // Step down to the first scale that clears, then close in on the edge.
  // (Not a plain bisection from the top: shrinking also lowers the crown
  // into the side copy's band, so "clears" is not monotonic far from it.)
  let bad = s;
  while (s > MIN_SCALE && !clears(at, s, floor, f, aspect)) {
    bad = s;
    s *= 0.97;
  }
  if (s <= MIN_SCALE) return MIN_SCALE;
  for (let i = 0; i < 6; i++) {
    const mid = (s + bad) / 2;
    if (clears(at, mid, floor, f, aspect)) s = mid;
    else bad = mid;
  }
  return s;
}

/** The share of the pull-back still to go `time` seconds into a growth that
 *  reaches full size at `end`: eased (fast first: a young tree gains size
 *  quickest), none left from `end` on. */
function toGo(time: number, end: number): number {
  const u = end > 0 ? Math.min(1, Math.max(0, time / end)) : 1;
  return (1 - u) * (1 - u);
}

/** `tempo`: how much faster than the original the tree grows. */
export function createViewFit(camera: THREE.PerspectiveCamera, engine: TreeEngine, tempo = 1): ViewFit {
  const followTime = FOLLOW_TIME / tempo;
  const settleTime = SETTLE_TIME / tempo;
  const giveWayTime = GIVE_WAY_TIME / tempo;
  const urgentTime = URGENT_TIME / tempo;
  const seenAt = new THREE.Vector3();
  let frame: TreeFrame | null = null;
  let axis: { x: number; z: number } | null = null;
  let plan: GrowthPlan | null = null;
  let scale = 1;
  let dots = 1;
  let fitted = false;
  // The zoom (scale over the original camera's distance from the foot of
  // the axis) and its speed.
  let zoom = 0;
  let zoomSpeed = 0;
  /** On the plan's move exactly; false while a spring eases onto it (after
   *  a layout change, or once the live limit had to stop it). */
  let following = false;
  /** The move for this room and window, as zooms: from the sapling's close
   *  view (`start`) to the grown tree's framing (`final`); and what it was
   *  worked out for. */
  let start = 0;
  let final = 0;
  let movedFor = '';
  /** The tree in front of the camera, as it stands. */
  const sight = emptySight();
  // Where the tree is this frame, as seen (not round its circle): how far it
  // reaches left and right of the centre line, as fractions of the width,
  // and its highest point.
  let seenLeft = 0;
  let seenRight = 0;
  let seenTop = 0;

  /** Measures the tree in front of the camera for frame `f`; false before
   *  there is one. */
  const measureLive = (f: TreeFrame): boolean => {
    const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * 2;
    const across = tall * camera.aspect;
    seenLeft = 0;
    seenRight = 0;
    seenTop = Infinity;
    const see = (p: THREE.Vector3) => {
      seenAt.copy(p).applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(0.5, -seenAt.z);
      const x = seenAt.x / (depth * across);
      seenLeft = Math.min(seenLeft, x);
      seenRight = Math.max(seenRight, x);
      seenTop = Math.min(seenTop, 0.5 - seenAt.y / (depth * tall));
    };
    // Narrower than this at the largest scale, a point can meet no limit.
    const slim = ((halfOf(f) - Math.max(f.side, EDGE_PAD)) / SCALE_BOUND) * camera.aspect;
    if (!measure(sight, camera, engine, axis, slim, see)) return false;
    seenTop = Math.min(seenTop, sight.base);
    return true;
  };

  /** The move for frame `f`: worked out again only when the room or the
   *  window changes. The grown tree's framing is the most every moment ahead
   *  allows: well under the line nothing may pass wherever the camera stands
   *  then, and, where it settles, the crown on the rise line (with the grown
   *  tree's margin). The pull-back starts as close as every moment before
   *  full size allows too, up to PULL_BACK. Without a plan, the tree in
   *  front of the camera as it stands, every frame. */
  const plot = (f: TreeFrame, floor: number, settled: number, key: string) => {
    const aspect = camera.aspect;
    const room = (at: Sight, last: boolean) =>
      Math.min(
        last ? SETTLED_ROOM * solve(at, floor, f, f.rise, aspect) : Infinity,
        GROWING_ROOM * solve(at, floor, f, f.top, aspect),
      ) / at.distance;
    const ahead = plan;
    if (!ahead) {
      final = Math.min(settled, SETTLED_ROOM * (solve(sight, floor, f, f.rise, aspect) / sight.distance));
      start = final;
      movedFor = '';
      return;
    }
    if (key === movedFor) return;
    movedFor = key;
    if (fitted) following = false;
    const rooms = ahead.samples.map((m, i) => ({ time: m.time, room: room(m.sight, i === ahead.samples.length - 1) }));
    final = settled;
    for (const m of rooms) final = Math.min(final, m.room);
    start = final * PULL_BACK;
    for (const m of rooms) {
      const left = toGo(m.time, ahead.end);
      if (left > 0) start = Math.min(start, final + (m.room - final) / left);
    }
  };

  /** Where the zoom is asked to be `time` seconds into the growth: the
   *  pull-back from the sapling's close view, landing on the grown tree's
   *  framing when it reaches full size. */
  const pullBack = (time: number, end: number, settled: number): number => {
    const left = toGo(time, end);
    return Math.min(final + (start - final) * left, settled * (1 + (CLOSE_UP - 1) * left));
  };

  /** Moves the zoom toward `target` for `dt` seconds, `hard` its ceiling. */
  const ease = (target: number, hard: number, dt: number, growing: boolean) => {
    let time = growing ? followTime : target < zoom ? giveWayTime : settleTime;
    // Running out of room while asked to give way: the same spring,
    // stiffening as the room runs out (never switched), so the zoom yields
    // in time and its speed still never steps.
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
  };

  let tree: ViewFit['tree'] = null;
  let home: ViewFit['home'] = null;

  return {
    get scale() {
      return scale;
    },
    get zoom() {
      return zoom;
    },
    get dots() {
      return dots;
    },
    get tree() {
      return tree;
    },
    get home() {
      return home;
    },
    setFrame(next) {
      // The copy's boxes (`clear`) move while the tagline types itself in;
      // they are the floating dots' business, not the framing's.
      const room = (f: TreeFrame | null) => (f ? JSON.stringify({ ...f, clear: undefined }) : '');
      if (room(next) !== room(frame)) movedFor = '';
      frame = next;
    },
    setPlan(next) {
      plan = next;
      movedFor = '';
    },
    setAxis(x, z) {
      axis = { x, z };
    },
    update(vw, vh, dt, time) {
      camera.aspect = vw / Math.max(1, vh);
      if (!frame || !measureLive(frame)) {
        scale = 1;
        dots = 1;
        tree = null;
        home = null;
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
      const settled = (frame.maxScale ?? MAX_SCALE) / SETTLED_DISTANCE;
      // The move, then the largest the tree in front of us may be drawn
      // right now without passing a line.
      plot(frame, floor, settled, `${vw}x${vh}`);
      const hard = solve(sight, floor, frame, frame.top, camera.aspect) / sight.distance;
      const end = plan?.end ?? 0;
      const target = pullBack(time, end, settled);
      if (dt === null || !fitted) {
        zoom = Math.min(target, hard);
        zoomSpeed = 0;
        fitted = true;
        following = plan !== null;
      } else if (following) {
        // On the move: exactly where it is asked to be, at any frame rate.
        const next = Math.min(target, hard);
        if (next < target) following = false;
        zoomSpeed = dt > 0 ? (next - zoom) / dt : 0;
        zoom = next;
      } else {
        ease(target, hard, dt, time < end);
        // Back on the move once the spring has come to rest on it.
        if (plan && Math.abs(zoom - target) <= RESUME * target && Math.abs(zoomSpeed) <= RESUME_SPEED * target) {
          zoom = Math.min(target, hard);
          following = true;
        }
      }
      scale = Math.max(MIN_SCALE, zoom * sight.distance);
      // A dot's size on screen goes with its world size over the camera's
      // distance, times the scale: sized at the grown tree's framing for this
      // distance it stays one size while the camera approaches and the zoom
      // pulls back.
      dots = Math.max(MIN_SCALE, Math.min(final, zoom) * sight.distance);
      // A view offset maps the full view to pixels 1:1, so a full view smaller
      // than the window draws everything smaller (the window reaches past it).
      // Only the zoom eases: the offset is exact every frame, so the base
      // stays on the ground line while the original camera moves.
      // The trunk (the view's centre line) stands in the middle of its part.
      const fullW = vw * scale, fullH = vh * scale;
      const trunk = ((frame.left ?? 0) + (frame.right ?? 1)) / 2;
      // The tree as seen: from its highest point down to the foot of the trunk.
      const top = floor - (sight.base - seenTop) * scale;
      const left = trunk + seenLeft * scale, right = trunk + seenRight * scale;
      tree = { cx: (left + right) / 2, cy: (top + floor) / 2, rx: (right - left) / 2, ry: (floor - top) / 2 };
      // The grown tree, framed: the plan's last moment at the move's last
      // zoom (without a plan, the rise line stands in for its crown).
      const grown = plan?.samples[plan.samples.length - 1]?.sight;
      const crown = grown ? floor - (grown.base - grown.crown) * Math.max(MIN_SCALE, final * grown.distance) : frame.rise;
      home = { cx: trunk, cy: (crown + floor) / 2 };
      camera.setViewOffset(fullW, fullH, fullW / 2 - trunk * vw, (sight.base * scale - floor) * vh, vw, vh);
      camera.updateProjectionMatrix();
    },
  };
}
