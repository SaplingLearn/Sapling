/*
 * The constellation: a course's concepts as points in space, for the landing
 * page's scroll act. A hundred points that start as strangers scattered
 * through the frame, gather into three courses as lines join them, take
 * their mastery colours, and then hold still to be turned by hand. It is the
 * page's earlier node scene (the same four screens, the same colours, a ring
 * round each named concept and its name beside it), redrawn in the hero's
 * own material: three.js points and hairlines, with real depth. It draws the
 * sample semester the live graph below it draws (lib/landing/sampleCourse).
 *
 * The page drives it with two numbers: how far the stage has entered the
 * window, and how far through the pinned scroll the reader is. A sideways
 * drag turns it. Everything else (the slow turn, the lean toward the
 * pointer, the bob) is ambient. Under reduced motion, or in a test build, it
 * is one still frame.
 *
 * A page may then hand the finished map to a frame of its own (`handOff`,
 * ./handOff): the scene's own motion stops, it draws only inside the clip
 * it is given, the whole picture is fitted as one image, each course is
 * carried as one piece to where the frame's real graph draws it, and each
 * named point, its name, its ring and its lines (./sceneNames,
 * ./sceneLinks) slide onto what the real graph draws for them (`setSeats`),
 * the filler points fading, so that the real graph can take over with no
 * change to see. While its own motion is still running the scene draws on
 * its own clock, once a frame; once it has stopped, only when the page
 * hands it a new frame.
 */
import * as THREE from 'three';
import { IS_TEST_MODE } from '@/lib/testMode';
import { NO_FIT, boxOf, type Rect, type SceneHandOff, type Seats } from './handOff';
import type { ConstellationPalette } from './palette';
import { trackPointer } from './pointer';
import { CONSTELLATION_LABELS, LINKS, STARS, isFillerLink, meshes, writeSeats, type Star } from './points';
import { lineLayer } from './sceneLinks';
import { pageSide } from './scenePage';

export { CONSTELLATION_LABELS };

const FOV = 38;
const CAMERA_Z = 12.5;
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
  /** The box of the points that have seats (else of the named concepts and
   *  hubs), container px, as the act's finished map draws them, its own
   *  motion stopped. */
  restBox(): Rect | null;
  dispose(): void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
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


/**
 * Mounts the constellation into `container` (which it fills). `labels` are
 * the page's own elements for CONSTELLATION_LABELS, in that order: the scene
 * only moves them and sets how visible they are.
 */
export function mountConstellation(
  container: HTMLElement,
  labels: readonly (HTMLElement | null)[],
  { palette = 'landing', colourAt = [0.46, 0.7], namesAt = [0.6, 0.74] }: ConstellationOptions = {},
): Constellation {
  const renderer = createRenderer();
  if (!renderer) return { set() {}, handOff() {}, setSeats() {}, restBox: () => null, dispose() {} };
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.position = 'relative';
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
  let pixelsPerUnit = 1;
  let time = 0;
  let visible = true;
  let raf = 0;
  let last = performance.now();
  const at = new THREE.Vector3();
  // The hand-off: its frame, what the real graph draws, and the finished
  // map's box (once per size and seats).
  let hand: SceneHandOff | null = null;
  let seats: Seats | null = null;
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
    now: () => ({ hand, seats, through, lines, pixelsPerUnit }),
  });

  const render = (clip: Rect | undefined) => {
    if (!clip) {
      renderer.render(scene, camera);
      return;
    }
    // Only inside the clip (its corners and the names: the page's clip-path).
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    renderer.setScissor(clip.left, height - clip.top - clip.height, clip.width, clip.height);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    renderer.setScissorTest(false);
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
    shared.uFlat.value = hand ? hand.flat : 0;
    shared.uFiller.value = hand ? hand.fillers : 1;
    aim(hand ? hand.ambient : 1);
    render(hand?.clip);
    page.draw();
  };

  const fit = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    renderer.setSize(width, height);
    lines?.resize(width, height, renderer.getPixelRatio());
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const upright = aspect < 0.95;
    rig.rotation.z = upright ? Math.PI / 2 : 0;
    rig.scale.setScalar(upright ? 0.44 : Math.min(1, Math.max(0.62, aspect / 1.7)));
    // The picture stands in the upper part of the frame: the captions have
    // the foot of it.
    rig.position.y = upright ? 1.2 : 0.75;
    pixelsPerUnit = (height / (2 * Math.tan((FOV * Math.PI) / 360))) * rig.scale.x;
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
      // On its own clock, the next frame draws this; else draw it now.
      run();
      if (!next) lines?.draw(null, new Map());
    },
    setSeats(next) {
      seats = next;
      writeSeats(starGeom, linkGeom, ends, next);
      page.seat(next);
      rest = null;
      if (hand && !looping() && !hidden()) draw();
    },
    restBox() {
      if (rest) return rest;
      const seated = STARS.filter((s) => (seats ? s.id && seats.nodes.has(s.id) : s.id));
      // The finished map's own pose: the scroll's turn, none of its own.
      const saved = [turn.rotation.x, turn.rotation.y];
      const wasThrough = through;
      through = 1;
      aim(0);
      rest = boxOf(seated.map((s) => toScreen(s)));
      through = wasThrough;
      turn.rotation.x = saved[0];
      turn.rotation.y = saved[1];
      rig.updateMatrixWorld(true);
      return rest;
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
