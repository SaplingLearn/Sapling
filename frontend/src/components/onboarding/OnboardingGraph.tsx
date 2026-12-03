"use client";

/**
 * The node field behind every onboarding screen, drawn with the app graph's
 * hand-drawn marks (graphPaint.ts). The ambient field is a soft scatter of
 * nodes: paper neutrals, each with a trace of one of the app graph's course
 * colours, drifting and turning slowly and thinning out behind the screen's
 * content. Over it each completed
 * chapter grows a cluster in the app's green up the left margin, and the
 * active chapter shows a faint preview of its own (chapterLayer.ts). The zoom
 * drives the intro (2.5) and the outro (5.5).
 *
 * The renderer runs off refs, not React state: props are copied into a
 * mutable `live` object every render and the rAF loop reads from it.
 */
import { useEffect, useRef } from "react";
import { createChapterLayer, type GraphPhase, type GraphZoom } from "./chapterLayer";
import { ambientColor, fillNode, nodeRim, readGraphInk } from "./graphPaint";

export type { GraphPhase, GraphZoom };

interface Props {
  phase: GraphPhase;
  zoom: GraphZoom;
  activeChapter: number;
  completed: number[];
  /** Rotation speed multiplier (design default 0.5). */
  speed?: number;
}

/** Ambient nodes scattered about the scene, besides the hero ones. */
const AMBIENT_NODES = 155;
/** How many of them carry the hint of green; the rest are paper neutrals. */
const HINT_SHARE = 0.18;
/** How often a node's trace is each course colour (graphPaint.ts traces); the rest take one of the two neutrals after them. */
const TRACE_WEIGHTS = [0.2, 0.16, 0.14, 0.12, 0.1, 0.08];
const AMBIENT_CLUSTERS = [
  { x: -600, y: -250, z: 80 }, { x: -350, y: -100, z: -120 }, { x: -100, y: -300, z: 200 }, { x: 150, y: -150, z: -80 },
  { x: 400, y: -250, z: 150 }, { x: 600, y: -100, z: -50 }, { x: -500, y: 100, z: -150 }, { x: -200, y: 200, z: 100 },
  { x: 50, y: 150, z: -200 }, { x: 300, y: 250, z: 120 }, { x: 550, y: 150, z: -100 }, { x: -400, y: 350, z: 60 },
  { x: 0, y: 0, z: 0 }, { x: 200, y: -50, z: -150 },
];
/** A few nodes with a place of their own, left of centre: each a different course colour's trace. */
const HERO = [
  { ox: -222, oy: -29, oz: 15, trace: 0, seed: 10.0 },
  { ox: -81, oy: -42, oz: 30, trace: 2, seed: 12.6 },
  { ox: -168, oy: 59, oz: 20, trace: 4, seed: 15.2 },
];
const FL = 1000;
/** The scene's turn per frame at speed 1, and how far a node bobs (scene units). */
const TURN = 0.00065, BOB = 10.5;
/**
 * The clearing behind the screen's content: an ellipse about the page's centre
 * (its radii as shares of the page), inside which ambient nodes are drawn at
 * 1 - CLEAR.wash, easing back to full at its edge. Each node is faded on its
 * own, so the page's flat colour is never blended (a CSS gradient here banded
 * into rings).
 */
const CLEAR = { rx: 0.46, ry: 0.62, cy: 0.48, core: 0.4, wash: 0.72 };

interface AmbientNode {
  ox: number; oy: number; oz: number;
  /** Its colour (graphPaint.ts ambientColor): which trace, which neutral, or a hint of green. */
  trace: number; shade: number; hint: boolean;
  radius: number; seed: number; rim: number[];
}
function makeAmbient(): AmbientNode[] {
  const R = Math.random;
  const pickTrace = () => {
    const r = R();
    let sum = 0;
    for (let i = 0; i < TRACE_WEIGHTS.length; i++) { sum += TRACE_WEIGHTS[i]; if (r <= sum) return i; }
    return TRACE_WEIGHTS.length + (R() < 0.5 ? 0 : 1);
  };
  const field: AmbientNode[] = Array.from({ length: AMBIENT_NODES }, (_, i) => {
    const cl = AMBIENT_CLUSTERS[Math.floor(R() * AMBIENT_CLUSTERS.length)];
    const size = R();
    return {
      ox: cl.x + (R() - 0.5) * 280, oy: cl.y + (R() - 0.5) * 280, oz: cl.z + (R() - 0.5) * 280,
      trace: pickTrace(), shade: R(), hint: R() < HINT_SHARE,
      // 1.25 to 4.55, leaning small: half an even spread, half one skewed to the low end.
      radius: 1.25 + size * 2 + size * R() * 1.3, seed: R() * 100, rim: nodeRim(`ambient:${i}`),
    };
  });
  return field.concat(HERO.map((h, i) => ({
    ...h, shade: R(), hint: false, radius: 2.3 + R() * 0.75, rim: nodeRim(`hero:${i}`),
  })));
}

export function OnboardingGraph({ phase, zoom, activeChapter, completed, speed = 0.5 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ phase, zoom, activeChapter, completed, speed });
  useEffect(() => { live.current = { phase, zoom, activeChapter, completed, speed }; });
  /** Set while the loop is paused (reduced motion), so prop changes still repaint. */
  const repaint = useRef<(() => void) | null>(null);
  useEffect(() => { repaint.current?.(); }, [phase, zoom, activeChapter, completed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !ctx) return;

    const rm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let animating = !rm.matches;
    const ink = readGraphInk(canvas);
    const ambient = makeAmbient().map(n => ({ ...n, color: ambientColor(ink, n) }));
    const layer = createChapterLayer(ink);
    let curZoom = 1;
    let clusterProgress = 0;
    let ambientAlpha = 1;
    /** How far the clearing behind the content has opened (0..1). */
    let clearing = 0;
    let width = 0, height = 0, rot = 0, animId = 0, lastMs = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const cx = width / 2, cy = height / 2, nowMs = performance.now(), t = nowMs * 0.001;
      // Paused (reduced motion), a frame is a still: everything settles at once.
      const dtF = !animating ? Infinity : lastMs ? Math.min(4, (nowMs - lastMs) / 16.667) : 1;
      lastMs = nowMs;
      if (animating) rot += TURN * live.current.speed * dtF;
      const { phase, zoom } = live.current;
      ({ zoom: curZoom, clusterProgress, ambientAlpha } = layer.step(nowMs, dtF, live.current));
      // Open with the screens, closed for the intro line.
      const clearTarget = phase === "idle" || (phase === "out" && zoom === "rest") ? 0 : 1;
      clearing += (clearTarget - clearing) * (1 - Math.pow(0.97, dtF));
      const linkFade = Math.max(0, 1 - clusterProgress);
      const clearRx = width * CLEAR.rx, clearRy = height * CLEAR.ry, clearCy = height * CLEAR.cy;
      /** 1 in the open, down to 1 - CLEAR.wash in the middle of the clearing. */
      const cleared = (x: number, y: number) => {
        const d = Math.hypot((x - cx) / clearRx, (y - clearCy) / clearRy);
        const inside = Math.max(0, Math.min(1, (1 - d) / (1 - CLEAR.core)));
        return 1 - CLEAR.wash * clearing * inside * inside * (3 - 2 * inside);
      };

      const proj = ambient.map(n => {
        const ny = n.oy + Math.sin(t * 0.4 + n.seed) * BOB;
        const x = n.ox * Math.cos(rot) - n.oz * Math.sin(rot);
        const z = n.oz * Math.cos(rot) + n.ox * Math.sin(rot);
        const sc = FL / (FL + z);
        return { x: x * sc * curZoom + cx, y: ny * sc * curZoom + cy, z, sc: sc * curZoom, n };
      }).sort((a, b) => b.z - a.z);

      ctx.lineWidth = 0.65;
      ctx.strokeStyle = ink.line;
      for (let i = 0; linkFade > 0 && i < proj.length; i++) {
        const p1 = proj[i];
        const maxD = 70 * p1.sc, maxD2 = maxD * maxD;
        const aScale = 0.47 * Math.min(1, p1.sc) * linkFade * ambientAlpha * cleared(p1.x, p1.y);
        for (let j = i + 1; j < proj.length; j++) {
          const p2 = proj[j];
          const dx = p1.x - p2.x; if (dx > maxD || dx < -maxD) continue;
          const dy = p1.y - p2.y; if (dy > maxD || dy < -maxD) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxD2) {
            const a = (1 - Math.sqrt(d2) / maxD) * aScale;
            if (a > 0.004) { ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke(); }
          }
        }
      }
      ctx.globalAlpha = 1;
      // Fog and cluster dimming only blend in with zoom progress, so the
      // pre-zoom field renders at full colour.
      const zf = Math.max(0, Math.min(1, (curZoom - 1) / 1.5));
      for (const p of proj) {
        if (p.z <= -FL) continue;
        const breathe = 0.935 + 0.065 * Math.sin(t * 0.6 + p.n.seed);
        let fogA = p.z > 700 ? Math.max(0.6, 1 - (p.z - 700) / 900) : 1;
        if (clusterProgress > 0) fogA *= Math.max(0.75, 1 - clusterProgress * 0.25);
        fogA = 1 - (1 - fogA) * zf;
        const r = p.n.radius * p.sc * breathe;
        if (r > 0.1) {
          ctx.globalAlpha = fogA * ambientAlpha * cleared(p.x, p.y);
          ctx.fillStyle = p.n.color;
          fillNode(ctx, p.n.rim, p.x, p.y, r);
        }
      }
      ctx.globalAlpha = 1;
      layer.draw(ctx, nowMs, t, rot, cx, cy);
      if (animating) animId = requestAnimationFrame(draw);
    };
    const syncRepaint = () => { repaint.current = animating ? null : draw; };

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      const d = window.devicePixelRatio || 1;
      canvas.width = width * d; canvas.height = height * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      if (!animating) draw();
    };
    const onPref = () => {
      const next = !rm.matches;
      if (next === animating) return;
      animating = next;
      syncRepaint();
      cancelAnimationFrame(animId);
      draw();
    };
    window.addEventListener("resize", resize);
    rm.addEventListener?.("change", onPref);
    syncRepaint();
    resize();
    draw();
    return () => {
      repaint.current = null;
      window.removeEventListener("resize", resize);
      rm.removeEventListener?.("change", onPref);
      cancelAnimationFrame(animId);
    };
  }, []);

  return <canvas ref={canvasRef} className="ob-canvas" aria-hidden="true" />;
}
