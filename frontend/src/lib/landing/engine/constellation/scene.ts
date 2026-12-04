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
 * ./handOff): the scene's motion stops, it draws only inside the given clip,
 * each course is carried as one piece to where the frame's real graph draws
 * it, and each named point, its name, ring and lines (./sceneNames,
 * ./sceneLinks) slide onto what that graph draws (`setSeats`), so the real
 * graph can take over with no change to see. It draws on its own clock only
 * while its own motion runs; after that, only when handed a new frame.
 */
import * as THREE from 'three';
import { IS_TEST_MODE } from '@/lib/testMode';
import { NO_FIT, boxOf, type Rect, type SceneHandOff, type Seats, type Turn } from './handOff';
import type { ConstellationPalette } from './palette';
import { trackPointer } from './pointer';
import { CONSTELLATION_LABELS, LINKS, STARS, isFillerLink, meshes, writeSeats, type Star } from './points';
import { courseTurns, restRatios } from './seatFit';
import { lineLayer } from './sceneLinks';
import { pageSide } from './scenePage';
import { CAMERA_Z, FOV, clamp01, createRenderer, fitView, renderIn, smooth } from './sceneView';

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
  /** The box of the seated points (else of the named ones), container px,
   *  as the act's finished map draws them, its own motion stopped. */
  restBox(): Rect | null;
  /** How much larger the real graph draws a course than the finished map
   *  (the median over seated points; ./seatFit); null without seats. */
  restSpread(): number | null;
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
}

/** Mounts the constellation into `container` (which it fills). `labels`: the
 *  page's elements for CONSTELLATION_LABELS, in order, which it only moves
 *  and fades. */
export function mountConstellation(
  container: HTMLElement,
  labels: readonly (HTMLElement | null)[],
  { palette = 'landing', colourAt = [0.46, 0.7], namesAt = [0.6, 0.74] }: ConstellationOptions = {},
): Constellation {
  const renderer = createRenderer();
  if (!renderer) return { set() {}, handOff() {}, setSeats() {}, restBox: () => null, restSpread: () => null, dispose() {} };
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, CAMERA_Z);
  // `rig` fits the picture to the window (a tall window stands the three
  // courses one above another); `turn` is the slow motion inside it.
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
  // The hand-off: its frame, what the real graph draws, and the finished
  // map's box (once per size and seats).
  let hand: SceneHandOff | null = null;
  let seats: Seats | null = null;
  let turns: Turn[] = [];
  let rest: Rect | null = null;
  const hidden = () => Boolean(hand && !hand.drawn);
  /** Runs on its own clock: the act, or a hand-off whose motion has not stopped. */
  const looping = () => !still() && visible && !hidden() && !(hand && hand.ambient <= 0);

  /** The picture's turn: the scroll's, and `ambient` of its own motion. */
  const aim = (ambient: number) => {
    const { yaw, pitch } = pointer.state;
    turn.rotation.y = (through - 0.5) * 0.5 + ambient * (Math.sin(time * 0.12) * 0.2 + leanX * 0.16 + yaw);
    turn.rotation.x = 0.05 + ambient * (leanY * 0.07 + pitch);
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
    now: () => ({ hand, seats, turns, through, lines, pixelsPerUnit }),
  });

  /** `read` with the finished map's own pose: the scroll's turn, none of
   *  its own. */
  const atRest = <T,>(read: () => T): T => {
    const saved = [turn.rotation.x, turn.rotation.y], wasThrough = through;
    through = 1;
    aim(0);
    const out = read();
    through = wasThrough;
    [turn.rotation.x, turn.rotation.y] = saved;
    rig.updateMatrixWorld(true);
    return out;
  };

  const draw = () => {
    shared.uTime.value = time;
    shared.uBob.value = hand ? hand.ambient : 1;
    starMat.uniforms.uAppear.value = smooth(0.15, 1, enter);
    shared.uGather.value = smooth(0.14, 0.38, through);
    linkMat.uniforms.uLinks.value = smooth(0.2, 0.46, through);
    linkMat.uniforms.uLines.value = hand ? hand.lines : 0;
    shared.uColor.value = smooth(colourAt[0], colourAt[1], through);
    const fit = hand?.fit ?? NO_FIT;
    shared.uFit.value.set(fit.scale, fit.x, fit.y);
    shared.uGroup.value = hand ? hand.group : 0;
    const seatMap = hand?.seatMap ?? NO_FIT;
    shared.uSeatMap.value.set(seatMap.scale, seatMap.x, seatMap.y);
    shared.uFlat.value = hand ? hand.flat : 0;
    shared.uFiller.value = hand ? hand.fillers : 1;
    aim(hand ? hand.ambient : 1);
    shared.uHubReach.value = page.hubReach();
    renderIn(renderer, scene, camera, hand?.clip, height);
    page.draw();
  };

  const fit = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    pixelsPerUnit = fitView(renderer, camera, rig, width, height);
    lines?.resize(width, height, renderer.getPixelRatio());
    starMat.uniforms.uPixels.value = pixelsPerUnit * renderer.getPixelRatio();
    starMat.uniforms.uDpr.value = renderer.getPixelRatio();
    shared.uView.value.set(width, height);
    rest = null;
  };

  const frame = () => {
    raf = 0;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    time += dt;
    // Ease toward where the scroll and the pointer are, so neither jerks it.
    const k = 1 - Math.exp(-dt * 7);
    enter += (wantEnter - enter) * k;
    through += (wantThrough - through) * k;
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
      if (still() && !hand) run();
    },
    handOff(next) {
      if (!next && hand) canvas.style.cursor = 'grab';
      if (next && !hand) {
        // The act's beats are over: no easing toward the scroll now.
        enter = wantEnter = 1;
        through = wantThrough = 1;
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
      // Drawn now, in step with the page's writes: its own clock running,
      // this frame of it; else run() draws it (or starts the clock).
      if (raf && looping()) {
        cancelAnimationFrame(raf);
        frame();
      } else run();
      if (!next) lines?.draw(null, new Map());
    },
    setSeats(next) {
      seats = next;
      turns = next ? atRest(() => courseTurns(next, (s) => toScreen(s))) : [];
      writeSeats(starGeom, linkGeom, ends, next, turns);
      page.seat(next);
      rest = null;
      if (hand && !looping() && !hidden()) draw();
    },
    restBox() {
      if (rest) return rest;
      const seated = STARS.filter((s) => (seats ? s.id && seats.nodes.has(s.id) : s.id));
      rest = boxOf(atRest(() => seated.map((s) => toScreen(s))));
      return rest;
    },
    restSpread() {
      if (!seats) return null;
      const ratios = atRest(() => restRatios(seats as Seats, toScreen));
      return ratios.length ? ratios.sort((a, b) => a - b)[ratios.length >> 1] : null;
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
