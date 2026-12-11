/*
 * The constellation's view (./scene): its renderer, how the picture is
 * fitted to the window, and a frame drawn only inside the hand-off's clip.
 */
import * as THREE from 'three';
import type { Rect } from './handOff';

export const FOV = 38;
export const CAMERA_Z = 12.5;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Smoothstep of `v` over from..to. */
export const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export function createRenderer(): THREE.WebGLRenderer | null {
  try {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    // Over the named lines' own layer (./sceneLinks), which sits before it.
    canvas.style.position = 'relative';
    return renderer;
  } catch {
    return null;
  }
}

/** Whether a window this shape takes the tall arrangement (points.ts
 *  `arrange`): the three courses one above another. */
export const isTall = (width: number, height: number) => width / height < 0.95;

/** Sizes the view to `width` × `height` px and fits the picture to it (on a
 *  tall window the points stand in their tall arrangement, ./points
 *  `arrange`, which the caller makes; nothing is turned on its side). The
 *  picture stands in the upper part of the frame and the captions have the
 *  foot of it; `centred`, with no captions, it stands in the middle. A tall
 *  one is as large as the window's width and its room allow. Returns the px
 *  one scene unit spans at the picture's depth. */
export function fitView(
  renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, rig: THREE.Group, width: number, height: number,
  reach: { x: number; y: number },
  centred = false,
): number {
  renderer.setSize(width, height);
  const aspect = width / height;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  rig.rotation.z = 0;
  if (isTall(width, height)) {
    // The view's half height and half width at the picture's depth.
    const halfH = CAMERA_Z * Math.tan((FOV * Math.PI) / 360);
    const halfW = halfH * aspect;
    // `reach`: how far the points go from the middle (./points `reach`).
    // The picture may fill 96% of the width (its outermost points are
    // faint fillers), and stands between 7% under the frame's top and 22%
    // over its foot (the captions' room), or, centred, 10% from each.
    const [top, foot] = centred ? [halfH * 0.8, -halfH * 0.8] : [halfH * 0.86, -halfH * 0.56];
    const scale = Math.min(0.8, (halfW * 0.96) / reach.x, (top - foot) / 2 / reach.y);
    rig.scale.setScalar(scale);
    rig.position.y = (top + foot) / 2;
  } else {
    rig.scale.setScalar(Math.min(1, Math.max(0.62, aspect / 1.7)));
    rig.position.y = centred ? 0 : 0.75;
  }
  return (height / (2 * Math.tan((FOV * Math.PI) / 360))) * rig.scale.x;
}

/** Draws the scene, only inside `clip` when given (its round corners and
 *  the names are the page's clip-path). `height`: the view's, px. */
export function renderIn(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, clip: Rect | undefined, height: number) {
  if (!clip) {
    renderer.render(scene, camera);
    return;
  }
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  renderer.setScissor(clip.left, height - clip.top - clip.height, clip.width, clip.height);
  renderer.autoClear = false;
  renderer.render(scene, camera);
  renderer.autoClear = true;
  renderer.setScissorTest(false);
}
