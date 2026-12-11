/*
 * The constellation: the sample semester's concepts (lib/landing/sampleCourse)
 * as three.js points and hairlines with real depth, for the landing page's
 * scroll act. A hundred strangers scattered through the frame gather into
 * three courses as lines join them, take their mastery colours, and hold
 * still to be turned by hand. The page drives it with two numbers (how far
 * the stage has entered the window, how far through the pinned scroll the
 * reader is); the slow turn, the lean toward the pointer and the bob are
 * ambient. Under reduced motion, or in a test build, it is one still frame.
 *
 * A page may hand the finished map to a frame of its own (`handOff`,
 * ./handOff): it draws only inside the given clip, its turn runs on to rest,
 * and each point the frame's real graph draws, its name, ring and lines
 * (./sceneNames, ./sceneLinks) go straight onto what that graph draws
 * (`setSeats`), so the real graph can take over with no change to see. Such
 * a page has the act's own motion settle first (`settleAt`), so every visit
 * hands over the same pose. It draws on its own clock only while its own
 * motion runs or it is still easing to the scroll; after that, only when
 * handed a new frame.
 */
import * as THREE from 'three';
import { IS_TEST_MODE } from '@/lib/testMode';
import { ACT_TURN, type SceneHandOff, type Seats } from './handOff';
import type { ConstellationPalette } from './palette';
import { trackPointer } from './pointer';
import { CONSTELLATION_LABELS, LINKS, STARS, arrange, isFillerLink, meshes, reach, writeSeats, type Star } from './points';
import { lineLayer } from './sceneLinks';
import { pageSide } from './scenePage';
import { CAMERA_Z, FOV, clamp01, createRenderer, fitView, isTall, renderIn, smooth } from './sceneView';

export { CONSTELLATION_LABELS };

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface Constellation {
  /** `enter`: how far the stage has come into the window, 0..1. `through`:
   *  how far through the pinned scroll the reader is, 0..1. */
  set(enter: number, through: number): void;
  /** One frame of the hand-off (./handOff); null puts the scene back as the
   *  act draws it. */
  handOff(state: SceneHandOff | null): void;
  /** What the frame's real graph draws, by node id (container px); null:
   *  nothing known yet. */
  setSeats(seats: Seats | null): void;
  dispose(): void;
}

export interface ConstellationOptions {
  /** Which colours mastery gives the points (./palette): the node scene's
   *  own (`landing`, the default) or the app's graph palette (`app`). */
  palette?: ConstellationPalette;
  /** The stretch of the pinned scroll (0..1) over which the points take
   *  their colours, left to right (default 0.46..0.7). */
  colourAt?: readonly [number, number];
  /** The stretch over which the concepts' names come in (default 0.6..0.74). */
  namesAt?: readonly [number, number];
  /** The stretch over which the act's own motion (the slow sway, the lean
   *  toward the pointer, a drag's turn, the bob) settles to none, so the
   *  finished map ends on one pose for every visitor (default: never). */
  settleAt?: readonly [number, number];
  /** No captions under the picture: it stands in the middle of the frame
   *  rather than in its upper part (the waitlist screens). */
  centred?: boolean;
}

/** Mounts the constellation into `container` (which it fills). `labels`: the
 *  page's elements for CONSTELLATION_LABELS, in order, which it only moves
 *  and fades. */
export function mountConstellation(
  container: HTMLElement,
  labels: readonly (HTMLElement | null)[],
  { palette = 'landing', colourAt = [0.46, 0.7], namesAt = [0.6, 0.74], settleAt, centred = false }: ConstellationOptions = {},
): Constellation {
  const renderer = createRenderer();
  if (!renderer) return { set() {}, handOff() {}, setSeats() {}, dispose() {} };
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, CAMERA_Z);
  // `rig` fits the picture to the window (on a tall window the points take
  // their tall arrangement, ./points `arrange`); `turn` is the slow motion
  // inside it.
  const rig = new THREE.Group();
  const turn = new THREE.Group();
  rig.add(turn);
  scene.add(rig);

  const { starGeom, linkGeom, ends, shared, starMat, linkMat } = meshes(palette, turn);
  // The named lines' own layer, made on the first hand-off.
  let lines: ReturnType<typeof lineLayer> | null = null;

  const reduceMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  const still = () => IS_TEST_MODE || reduceMotion.matches;

  let width = 1, height = 1;
  let wantEnter = 0, wantThrough = 0;
  let enter = 0, through = 0;
  let leanX = 0, leanY = 0;
  let pixelsPerUnit = 1, time = 0;
  let visible = true;
  let raf = 0, last = performance.now();
  const at = new THREE.Vector3();
  // The hand-off: its frame, and what the real graph draws.
  let hand: SceneHandOff | null = null;
  let seats: Seats | null = null;
  const hidden = () => Boolean(hand && !hand.drawn);
  /** How much of the act's own motion is left (none while handed off;
   *  all of it in a still frame, which has no hand-off to settle for). */
  const ambient = () => (hand ? 0 : settleAt && !still() ? 1 - smooth(settleAt[0], settleAt[1], through) : 1);
  /** Still easing toward the scroll (which also runs on into a hand-off,
   *  so entering it fast never jumps the turn). */
  const easing = () => Math.abs(wantEnter - enter) > 1e-4 || Math.abs(wantThrough - through) > 1e-4;

  /** The picture's turn: the scroll's, the hand-off's run-on (`extra`),
   *  and `amount` of its own motion. */
  const aim = (amount: number, extra = 0) => {
    const { yaw, pitch } = pointer.state;
    turn.rotation.y = (through - 0.5) * ACT_TURN + extra + amount * (Math.sin(time * 0.12) * 0.2 + leanX * 0.16 + yaw);
    turn.rotation.x = 0.05 + amount * (leanY * 0.07 + pitch);
    rig.updateMatrixWorld(true);
  };
  /** A star as the window sees it, px, and its depth (`bob`: how much of
   *  its slow bob, as the shaders add it). */
  const toScreen = (s: Star, bob = 0) => {
    at.copy(s.home);
    at.y += Math.sin(time * 0.5 + s.seed * 40) * 0.05 * bob;
    at.applyMatrix4(turn.matrixWorld);
    const depth = camera.position.z - at.z;
    at.project(camera);
    return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height, depth };
  };

  // The names and the named lines: the page's side of each frame.
  const page = pageSide({
    labels, palette, namesAt, toScreen,
    now: () => ({ hand, seats, through, lines, pixelsPerUnit, bob: ambient(), still: still() }),
  });
  /** Runs on its own clock: the act's own motion, easing to the scroll, or
   *  a name still sliding to its side (./sceneNames `settling`). */
  const looping = () => !still() && visible && !hidden() && (ambient() > 0 || easing() || page.settling());

  const draw = () => {
    const amount = ambient();
    shared.uTime.value = time;
    shared.uBob.value = amount;
    starMat.uniforms.uAppear.value = smooth(0.15, 1, enter);
    shared.uGather.value = smooth(0.14, 0.38, through);
    linkMat.uniforms.uLinks.value = smooth(0.2, 0.46, through);
    linkMat.uniforms.uLines.value = hand ? hand.lines : 0;
    shared.uColor.value = smooth(colourAt[0], colourAt[1], through);
    shared.uFlat.value = hand ? hand.flat : 0;
    shared.uFillers.value = hand ? hand.fillers : 0;
    aim(amount, hand ? hand.turn : 0);
    renderIn(renderer, scene, camera, hand?.clip, height);
    page.draw();
  };

  const fit = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    arrange(starGeom, linkGeom, ends, isTall(width, height));
    pixelsPerUnit = fitView(renderer, camera, rig, width, height, reach(), centred);
    lines?.resize(width, height, renderer.getPixelRatio());
    starMat.uniforms.uPixels.value = pixelsPerUnit * renderer.getPixelRatio();
    starMat.uniforms.uDpr.value = renderer.getPixelRatio();
    shared.uView.value.set(width, height);
  };

  const frame = () => {
    raf = 0;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    // The act's own clock slows as its motion settles, so its sway stops
    // drifting while it unwinds.
    time += dt * ambient();
    // Ease toward where the scroll and the pointer are, so neither jerks it.
    const k = 1 - Math.exp(-dt * 7);
    enter += (wantEnter - enter) * k;
    through += (wantThrough - through) * k;
    // Close enough: there, so the clock can stop.
    if (Math.abs(wantEnter - enter) <= 1e-4) enter = wantEnter;
    if (Math.abs(wantThrough - through) <= 1e-4) through = wantThrough;
    leanX += (pointer.state.x - leanX) * (1 - Math.exp(-dt * 2.5));
    leanY += (pointer.state.y - leanY) * (1 - Math.exp(-dt * 2.5));
    draw();
    if (looping()) raf = requestAnimationFrame(frame);
  };

  /** Starts or stops the scene's own clock; `drawNow`: when it is not
   *  running, draw this state at once. */
  const run = (drawNow = true) => {
    if (looping()) {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
      return;
    }
    cancelAnimationFrame(raf);
    raf = 0;
    if (still() && !hand) {
      enter = wantEnter;
      through = wantThrough;
    }
    if (drawNow && !hidden() && (still() || hand)) draw();
  };

  // A drag turns the picture (not while a page has handed it off).
  const pointer = trackPointer(canvas, () => Boolean(hand), () => {
    if (still()) draw();
  });
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  io.observe(container);
  const ro = new ResizeObserver(() => {
    fit();
    if (still() || hand) draw();
  });
  ro.observe(container);
  const onMotion = () => run();
  reduceMotion.addEventListener('change', onMotion);
  fit();
  run();

  return {
    set(nextEnter, nextThrough) {
      wantEnter = clamp01(nextEnter);
      wantThrough = clamp01(nextThrough);
      // Still: drawn now; else its clock (re)starts if it has to ease.
      run(still() && !hand);
    },
    handOff(next) {
      if (!next && hand) canvas.style.cursor = 'grab';
      if (next && !hand) {
        pointer.release();
        // Not to be dragged while handed off.
        canvas.style.cursor = '';
        if (!lines) {
          lines = lineLayer(container, canvas, LINKS.map((l) => (isFillerLink(l) ? null : [STARS[l.a].id ?? '', STARS[l.b].id ?? ''])));
          lines.resize(width, height, renderer.getPixelRatio());
          lines.seat(seats);
        }
      }
      hand = next;
      // Drawn now, in step with the page's writes: on its own clock (still
      // easing to the scroll), this frame of it; else run() draws it.
      if (looping()) {
        if (!raf) last = performance.now();
        cancelAnimationFrame(raf);
        frame();
      } else run();
      if (!next) lines?.draw(null, new Map());
    },
    setSeats(next) {
      seats = next;
      writeSeats(starGeom, linkGeom, ends, next);
      page.seat(next);
      if (hand && !looping() && !hidden()) draw();
    },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      reduceMotion.removeEventListener('change', onMotion);
      pointer.dispose();
      lines?.dispose();
      starGeom.dispose();
      linkGeom.dispose();
      starMat.dispose();
      linkMat.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
