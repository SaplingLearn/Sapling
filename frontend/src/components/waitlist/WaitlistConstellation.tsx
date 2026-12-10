'use client';

/**
 * The waitlist screens' picture: the landing page's constellation
 * (lib/landing/engine/constellation, the scroll act's scene) and the app's
 * own 2D knowledge graph, playing on their own, with nothing to touch.
 *
 * The sample semester's concepts and about a hundred unnamed ones gather
 * out of a scattered cloud into the 3D map, which turns once round so its
 * depth shows, then presses flat: every point goes onto its place in the
 * real 2D graph (`KnowledgeGraph`, laid out unseen in the same box; its
 * places read by the landing hand-off's own `readSeats`), the unnamed
 * points fade and the graph's lines come in, and the real graph shows,
 * still. Then it lifts back into 3D and turns again. The timeline is
 * ./constellationLoop. It is the landing page's own hand-off from the act
 * to the stage's graph (bodies/stage/useHandOff), played on a clock instead
 * of the scroll, both ways.
 *
 * Reduced motion: no scene; the 2D graph, still. The scene is mounted only
 * while the box is shown (the dialog keeps a phone-only copy hidden from
 * `sm`, which would otherwise run a WebGL context of its own). Without WebGL
 * (an old browser, jsdom) the box stays empty. It takes no pointer, and it is
 * decorative: the screen's heading and copy carry the meaning.
 */

import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import { KnowledgeGraph } from '@/components/graph/KnowledgeGraph';
import { readSeats } from '@/components/landing-v5/bodies/stage/readSeats';
import { cn } from '@/lib/cn';
import { MOTION } from '@/lib/designTokens';
import type { Seats } from '@/lib/landing/engine/constellation/handOff';
import type { Constellation } from '@/lib/landing/engine/constellation/scene';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';

import { frameAt } from './constellationLoop';

/** The smallest box the 2D graph is laid out in (px): a smaller box shows
 *  it scaled down whole, names included, rather than laid out cramped (in a
 *  phone's 310 x 155 strip the course codes ran over their own concepts). */
const LAYOUT_MIN = { w: 480, h: 300 };

/** The graph is at rest once nothing in it has moved for this long (ms),
 *  or this long after it was laid out, whichever comes first. */
const QUIET_MS = 300;
const MAX_MS = 4000;

type Size = { w: number; h: number };

/** The box's size while it is shown and WebGL is there; null otherwise. */
function useShownSize(box: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof window.WebGLRenderingContext === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      setSize((s) => (w > 0 && h > 0 ? (s && s.w === w && s.h === h ? s : { w, h }) : null));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  return size;
}

/** Where the real graph draws each node and link, in the box's px, once it
 *  has come to rest at this size. */
function useSeats(box: React.RefObject<HTMLDivElement | null>, layer: React.RefObject<HTMLDivElement | null>, size: Size | null) {
  const [seats, setSeats] = useState<Seats | null>(null);
  useEffect(() => {
    const el = layer.current, frame = box.current;
    if (!size || !el || !frame) return;
    const from = performance.now();
    let moved = from;
    let timer: ReturnType<typeof setTimeout>;
    const read = () => {
      const r = frame.getBoundingClientRect();
      const s = readSeats(el, r.top);
      if (s) setSeats(shiftX(s, r.left));
    };
    const check = () => {
      const now = performance.now();
      if (now - moved >= QUIET_MS || now - from >= MAX_MS) read();
      else timer = setTimeout(check, QUIET_MS);
    };
    const mo = new MutationObserver(() => {
      moved = performance.now();
    });
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ['transform', 'cx', 'cy', 'x1', 'y1'] });
    timer = setTimeout(check, QUIET_MS);
    return () => {
      mo.disconnect();
      clearTimeout(timer);
    };
  }, [box, layer, size]);
  return seats;
}

/** Seats read in the window's px (`readSeats` takes the box's top off),
 *  moved to the box's own by taking its left off too. */
function shiftX(s: Seats, dx: number): Seats {
  const nodes = new Map([...s.nodes].map(([id, n]) => [id, { ...n, x: n.x - dx, label: n.label && { ...n.label, x: n.label.x - dx } }]));
  const links = s.links.map((l) => ({ ...l, from: { ...l.from, x: l.from.x - dx }, to: { ...l.to, x: l.to.x - dx } }));
  return { nodes, links };
}

export function WaitlistConstellation({ className, testid = 'waitlist-art' }: { className?: string; testid?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const size = useShownSize(boxRef);
  const seats = useSeats(boxRef, layerRef, size);
  const still = Boolean(useReducedMotion());
  const sceneRef = useRef<Constellation | null>(null);
  const seatsRef = useRef<Seats | null>(null);
  const [graphShown, setGraphShown] = useState(false);
  const zoom = size ? Math.min(1, size.w / LAYOUT_MIN.w, size.h / LAYOUT_MIN.h) : 1;

  useEffect(() => {
    seatsRef.current = seats;
    sceneRef.current?.setSeats(seats);
  }, [seats]);

  // The scene, on its clock, while the box is shown (never under reduced motion).
  const shown = size !== null;
  useEffect(() => {
    const stage = stageRef.current;
    if (!shown || still || !stage) return;
    let cancelled = false;
    let raf = 0;
    void import('@/lib/landing/engine/constellation/scene').then(({ mountConstellation }) => {
      if (cancelled) return;
      const scene = mountConstellation(stage, [], { palette: 'app', centred: true });
      sceneRef.current = scene;
      scene.setSeats(seatsRef.current);
      const start = performance.now();
      const tick = (now: number) => {
        const f = frameAt((now - start) / 1000, seatsRef.current !== null);
        const clip = { left: 0, top: 0, width: stage.clientWidth, height: stage.clientHeight };
        scene.set(1, f.through);
        scene.handOff({ clip, turn: f.turn, flat: f.flat, fillers: f.fillers, names: 0, lines: f.lines, drawn: true });
        setGraphShown(f.graph);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [shown, still]);

  return (
    <div ref={boxRef} data-testid={testid} aria-hidden="true" className={cn('pointer-events-none relative w-full overflow-hidden', className)}>
      <div ref={stageRef} className="absolute inset-0" />
      {size && (
        <motion.div
          ref={layerRef}
          className="absolute top-0 left-0 origin-top-left"
          style={{ width: size.w / zoom, height: size.h / zoom, scale: zoom }}
          initial={false}
          animate={{ opacity: still || graphShown ? 1 : 0 }}
          transition={{ duration: MOTION.duration.slow, ease: MOTION.ease.out }}
        >
          <KnowledgeGraph
            legible
            bare
            colorMode="mastery"
            tooltip={false}
            nodes={SAMPLE_GRAPH.nodes}
            edges={SAMPLE_GRAPH.edges}
            width={Math.round(size.w / zoom)}
            height={Math.round(size.h / zoom)}
            fit
            zoomControls={false}
            wheelZoom="pinch"
          />
        </motion.div>
      )}
    </div>
  );
}
