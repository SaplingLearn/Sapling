/*
 * The pointer's pull on the constellation (scene.ts): where it is over the
 * window, -1..1 each way (the picture leans toward it), and the turn a drag
 * on the canvas has given it (it keeps the turn it was given). The canvas
 * takes sideways drags; a vertical swipe still scrolls the page.
 */

export interface PointerPull {
  /** Where the pointer is, -1..1, and the drag's turn. */
  readonly state: { x: number; y: number; yaw: number; pitch: number };
  /** Ends a drag in progress. */
  release(): void;
  dispose(): void;
}

/** `locked`: no drag starts (a page has the picture). `onDrag`: after each
 *  move of a drag. */
export function trackPointer(canvas: HTMLCanvasElement, locked: () => boolean, onDrag: () => void): PointerPull {
  const state = { x: 0, y: 0, yaw: 0, pitch: 0 };
  let dragging = false, dragX = 0, dragY = 0;
  const onMove = (e: PointerEvent) => {
    state.x = (e.clientX / window.innerWidth) * 2 - 1;
    state.y = (e.clientY / window.innerHeight) * 2 - 1;
    if (!dragging) return;
    state.yaw += (e.clientX - dragX) * 0.005;
    state.pitch = Math.max(-0.5, Math.min(0.5, state.pitch + (e.clientY - dragY) * 0.003));
    dragX = e.clientX;
    dragY = e.clientY;
    onDrag();
  };
  const onDown = (e: PointerEvent) => {
    if (locked()) return;
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
    canvas.style.cursor = 'grabbing';
  };
  const release = () => {
    dragging = false;
    canvas.style.cursor = 'grab';
  };
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  window.addEventListener('pointermove', onMove, { passive: true });
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  return {
    state,
    release,
    dispose() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      canvas.removeEventListener('pointerdown', onDown);
    },
  };
}
