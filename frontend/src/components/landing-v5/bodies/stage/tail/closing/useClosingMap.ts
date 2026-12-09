'use client';

/**
 * The closing's one motion, and the button's lean.
 *
 * One progress, 0..1, follows the button's row up the window (from 98% of
 * the window to 60%, or wherever the page's end leaves it), eased and
 * speed-capped so a jump to the page's end still plays the whole growth in
 * about a second, and scrolling back plays it backwards (closingMap has the
 * timeline). The map's points breathe a few px while the section is near
 * the window, and get out of the way: a mouse pushes every point within
 * NUDGE_REACH aside (a concept or course node under it swells), and a
 * press or tap anywhere in the section sends a ripple through them; each
 * eases back home. On a fine pointer the button leans toward it (at most 12
 * by 8 px) and its label a little further; the bridges are tied to the
 * button, so they follow. Reduced motion: the finished map, still, with no
 * lean, push or ripple.
 *
 * Everything is written to the nodes (transform and opacity), per frame,
 * only while the section is within 200 px of the window.
 */
import { useEffect, type RefObject } from 'react';
import { hashSeed } from '@/lib/data';
import {
  ARRIVE, BRIDGE, CLUSTERS, EDGE_AT, MOTES, TIER_AT, TIER_SPAN, WIDE_FROM, clamp01, layoutMap, ramp, type Layout, type Rect,
} from './mapData';

export interface ClosingRefs {
  section: RefObject<HTMLElement | null>;
  layer: RefObject<HTMLDivElement | null>;
  /** The button's wrapper, the part that leans. */
  magnet: RefObject<HTMLSpanElement | null>;
  button: RefObject<HTMLButtonElement | null>;
  label: RefObject<HTMLSpanElement | null>;
}

interface Pt { x: number; y: number }

/** `v` a damped step toward `target`, `dt` s on (0.16 s, at most 0.9 a second). */
function approach(v: number, target: number, dt: number): number {
  const step = (target - v) * (1 - Math.exp(-dt / 0.16));
  const next = v + Math.max(-0.9 * dt, Math.min(0.9 * dt, step));
  return Math.abs(target - next) < 1e-4 ? target : next;
}

/** A link from `a` toward `b`, `p` of the way drawn. */
function drawLink(el: HTMLElement | null, a: Pt, b: Pt, p: number) {
  if (!el) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) * p;
  el.style.transform = `translate3d(${a.x.toFixed(1)}px, ${(a.y - 0.75).toFixed(1)}px, 0) rotate(${Math.atan2(dy, dx).toFixed(4)}rad) scaleX(${len.toFixed(1)})`;
}

/** A slow drift for a point: a few px, its own phase and period. */
function drifter(id: string, amp: number) {
  const h = hashSeed(`drift:${id}`);
  const p1 = (h % 628) / 100, p2 = ((h >>> 10) % 628) / 100;
  const w1 = (Math.PI * 2) / (11 + (h % 5)), w2 = (Math.PI * 2) / (13 + ((h >>> 5) % 5));
  return (t: number): Pt => ({ x: amp * Math.sin(t * w1 + p1), y: amp * Math.cos(t * w2 + p2) });
}

const DRIFT = CLUSTERS.map((c) => c.nodes.map((n) => drifter(n.id, n.hub ? 2 : 3.2)));
const MOTE_DRIFT = MOTES.map((m) => drifter(m.id, 7));

/** How near (px past the button's edge) the pointer starts to pull it. */
const PULL = 96;

/** How near the mouse pushes a point aside (px), and how far at most. */
const NUDGE_REACH = 170;
const NUDGE = 34;
/** A press's ripple: how far it reaches (px), how far it pushes, how long
 *  it lasts (s). */
const RIPPLE_REACH = 260;
const RIPPLE = 40;
const RIPPLE_S = 0.9;
/** How much a node under the mouse swells. */
const SWELL = 0.3;

/** A point's push and swell, eased toward what the pointer asks. */
interface Give { x: number; y: number; hot: number }

/** The push the pointer and the ripple ask of a point at `at`. */
function asked(at: Pt, pointer: Pt | null, ripple: { x: number; y: number; age: number } | null): Pt {
  let x = 0, y = 0;
  const away = (from: Pt, reach: number, most: number) => {
    const dx = at.x - from.x, dy = at.y - from.y;
    const d = Math.hypot(dx, dy);
    if (d >= reach || d < 1e-3) return;
    const k = (1 - d / reach) ** 2 * most;
    x += (dx / d) * k;
    y += (dy / d) * k;
  };
  if (pointer) away(pointer, NUDGE_REACH, NUDGE);
  if (ripple) away(ripple, RIPPLE_REACH, RIPPLE * (1 - ripple.age / RIPPLE_S));
  return { x, y };
}

/** `g` eased toward `want` (and `hot`), `dt` s on. */
function ease(g: Give, want: Pt, hot: number, dt: number) {
  const k = 1 - Math.exp(-dt / 0.2);
  g.x += (want.x - g.x) * k;
  g.y += (want.y - g.y) * k;
  g.hot += (hot - g.hot) * (1 - Math.exp(-dt / 0.14));
  if (Math.abs(g.x) < 0.01 && Math.abs(g.y) < 0.01) g.x = g.y = 0;
}

/** The boxes in the section the motes keep off: each marked data-keep-clear,
 *  and any drawing inside one (the squirrel stands outside its row's box). */
function clearBoxes(section: HTMLElement): Rect[] {
  const sr = section.getBoundingClientRect();
  return Array.from(section.querySelectorAll('[data-keep-clear], [data-keep-clear] svg'), (el) => {
    const r = el.getBoundingClientRect();
    return { x0: r.left - sr.left, y0: r.top - sr.top, x1: r.right - sr.left, y1: r.bottom - sr.top };
  });
}

export function useClosingMap(refs: ClosingRefs) {
  useEffect(() => {
    const section = refs.section.current, layer = refs.layer.current, magnet = refs.magnet.current;
    const button = refs.button.current, label = refs.label.current;
    if (!section || !layer || !magnet || !button) return;
    // The map is decorative: without the observers (jsdom) it stays unshown.
    if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const q = (sel: string) => layer.querySelector<HTMLElement>(sel);
    const nodes = CLUSTERS.map((c, ci) => c.nodes.map((_, ni) => q(`[data-node="${ci}-${ni}"]`)));
    const grows = nodes.map((row) => row.map((el) => el?.querySelector<HTMLElement>('[data-grow]') ?? null));
    const tiers = nodes.map((row) => row.map((el) => Array.from(el?.querySelectorAll<SVGPathElement>('[data-tier]') ?? [])));
    const labels = nodes.map((row) => row.map((el) => el?.querySelector<HTMLElement>('[data-label]') ?? null));
    const edges = CLUSTERS.map((c, ci) => c.edges.map((_, ei) => q(`[data-edge="${ci}-${ei}"]`)));
    const bridges = CLUSTERS.map((_, ci) => q(`[data-bridge="${ci}"]`));
    const motes = MOTES.map((_, i) => q(`[data-mote="${i}"]`));

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    let layout: Layout | null = null;
    let shown = 0, last = 0, raf = 0, near = false;
    const lean = { x: 0, y: 0 };
    let pointer: Pt | null = null;
    let ripple: { x: number; y: number; at: number } | null = null;
    const give = {
      nodes: CLUSTERS.map((c) => c.nodes.map((): Give => ({ x: 0, y: 0, hot: 0 }))),
      motes: MOTES.map((): Give => ({ x: 0, y: 0, hot: 0 })),
    };

    const relayout = () => {
      const sr = section.getBoundingClientRect();
      const br = button.getBoundingClientRect();
      const wide = window.innerWidth >= WIDE_FROM;
      const centre = { x: br.left - sr.left + br.width / 2 - lean.x, y: br.top - sr.top + br.height / 2 - lean.y, hw: br.width / 2, hh: br.height / 2 };
      layout = layoutMap(section.clientWidth, section.clientHeight, centre, Math.max(0.042 * window.innerWidth, 22), wide, clearBoxes(section));
      // Each label its gap from its node's rim (the side is the class's).
      CLUSTERS.forEach((c, ci) => c.nodes.forEach((n, ni) => {
        const el = labels[ci][ni];
        if (!el || !layout) return;
        const side = wide ? n.labelWide : n.labelNarrow;
        const gap = layout.nodes[ci][ni].r + (n.hub ? 8 : 6);
        el.style.left = `${side === 'left' ? -gap - 2 : side === 'right' ? gap + 2 : 0}px`;
        el.style.top = `${side === 'above' ? -gap : side === 'below' ? gap : 0}px`;
      }));
      layer.toggleAttribute('data-ready', true);
      kick();
    };

    /** The progress the scroll asks for: from the button's row entering
     *  the window (98% down) to its sitting 60% down, or wherever the
     *  page's end leaves it. */
    const wanted = (sectionTop: number) => {
      if (!layout) return 0;
      const vh = window.innerHeight;
      const y = sectionTop + layout.button.y;
      const yAtEnd = y + window.scrollY - (document.documentElement.scrollHeight - vh);
      const start = 0.98 * vh;
      const end = Math.min(start - 120, Math.max(0.6 * vh, yAtEnd + 4));
      return clamp01((start - y) / (start - end));
    };

    /** Each point's give this frame: `local` is the mouse in the section's
     *  box, `rip` the ripple with its age. */
    const yieldTo = (local: Pt | null, rip: { x: number; y: number; age: number } | null, t: number, dt: number) => {
      const L = layout;
      if (!L) return;
      CLUSTERS.forEach((c, ci) => c.nodes.forEach((n, ni) => {
        const base = L.nodes[ci][ni], d = DRIFT[ci][ni](t);
        const at = { x: base.x + d.x, y: base.y + d.y };
        const hot = local && Math.hypot(local.x - at.x, local.y - at.y) < base.r + 16 ? 1 : 0;
        // The node under the mouse swells instead of running from it.
        ease(give.nodes[ci][ni], hot ? { x: 0, y: 0 } : asked(at, local, rip), hot, dt);
      }));
      MOTES.forEach((_, i) => {
        const m = L.motes[i];
        if (m) ease(give.motes[i], asked(m, local, rip), 0, dt);
      });
    };

    const draw = (p: number, t: number) => {
      const L = layout;
      if (!L) return;
      const arrive = ramp(ARRIVE[0], ARRIVE[1], p);
      CLUSTERS.forEach((c, ci) => {
        // From the edges: the sides, wide; above and below, narrow.
        const off = 1 - arrive;
        const ox = L.wide ? c.side * 56 * off : 0, oy = L.wide ? 0 : c.side * 28 * off;
        const at = c.nodes.map((n, ni) => {
          const base = L.nodes[ci][ni], d = DRIFT[ci][ni](t), g = give.nodes[ci][ni];
          return { x: base.x + ox + d.x + g.x, y: base.y + oy + d.y + g.y };
        });
        c.nodes.forEach((n, ni) => {
          const el = nodes[ci][ni];
          if (!el) return;
          el.style.transform = `translate3d(${at[ni].x.toFixed(1)}px, ${at[ni].y.toFixed(1)}px, 0)`;
          el.style.opacity = arrive.toFixed(3);
          const when = TIER_AT[ci][ni];
          let reached = 0;
          tiers[ci][ni].forEach((path, k) => {
            const v = ramp(when[k], when[k] + TIER_SPAN, p);
            reached += v;
            path.style.opacity = v.toFixed(3);
          });
          // A concept grows with each colour it takes; a course node with
          // its cluster's arrival.
          const grow = (n.hub ? 0.78 + 0.22 * arrive : 0.56 + 0.44 * (reached / Math.max(1, when.length))) * (1 + SWELL * give.nodes[ci][ni].hot);
          const g = grows[ci][ni];
          if (g) g.style.transform = `scale(${((L.nodes[ci][ni].r / n.r) * grow).toFixed(3)})`;
        });
        c.edges.forEach(([a, b], ei) => drawLink(edges[ci][ei], at[a], at[b], ramp(EDGE_AT[ci][ei][0], EDGE_AT[ci][ei][1], p)));
        const bridge = bridges[ci];
        if (!bridge || c.bridge === undefined) return;
        if (!L.wide) {
          bridge.style.transform = 'scaleX(0)';
          return;
        }
        // Into the button's side, wherever its lean has it (6 px under its
        // edge, so a press, which shrinks it, never opens a gap).
        const from = at[c.bridge];
        const bx = L.button.x + lean.x, by = L.button.y + lean.y;
        const dx = from.x - bx, dy = from.y - by;
        const k = Math.min((L.button.hw - 6) / Math.max(1e-3, Math.abs(dx)), (L.button.hh - 6) / Math.max(1e-3, Math.abs(dy)));
        drawLink(bridge, from, { x: bx + dx * k, y: by + dy * k }, ramp(BRIDGE[0], BRIDGE[1], p));
      });
      MOTES.forEach((_, i) => {
        const el = motes[i], m = L.motes[i];
        if (!el) return;
        if (!m) {
          el.style.opacity = '0';
          return;
        }
        const d = MOTE_DRIFT[i](t), g = give.motes[i];
        el.style.transform = `translate3d(${(m.x + d.x + g.x).toFixed(1)}px, ${(m.y + d.y + g.y).toFixed(1)}px, 0)`;
        // In one after another as the map arrives, not all at once.
        const lag = (i / MOTES.length) * 0.3;
        el.style.opacity = (ramp(ARRIVE[0] + lag, ARRIVE[1] + lag, p) * 0.85).toFixed(3);
      });
    };

    /** The lean toward a fine pointer near the button, eased. */
    const leanTo = (sr: DOMRect, dt: number) => {
      const L = layout;
      let tx = 0, ty = 0;
      if (L && pointer && fine.matches) {
        const dx = pointer.x - (sr.left + L.button.x), dy = pointer.y - (sr.top + L.button.y);
        const out = Math.hypot(Math.max(0, Math.abs(dx) - L.button.hw), Math.max(0, Math.abs(dy) - L.button.hh));
        const pull = clamp01(1 - out / PULL);
        tx = Math.max(-12, Math.min(12, dx * 0.12)) * pull;
        ty = Math.max(-8, Math.min(8, dy * 0.2)) * pull;
      }
      const k = dt > 0 ? 1 - Math.exp(-dt / 0.12) : 1;
      const nx = lean.x + (tx - lean.x) * k, ny = lean.y + (ty - lean.y) * k;
      const moved = Math.abs(nx - lean.x) > 0.01 || Math.abs(ny - lean.y) > 0.01;
      lean.x = Math.abs(nx) < 0.02 ? 0 : nx;
      lean.y = Math.abs(ny) < 0.02 ? 0 : ny;
      if (!moved && tx === 0 && ty === 0 && lean.x === 0 && lean.y === 0) return;
      magnet.style.transform = `translate3d(${lean.x.toFixed(2)}px, ${lean.y.toFixed(2)}px, 0)`;
      if (label) label.style.transform = `translate3d(${(lean.x * 0.4).toFixed(2)}px, ${(lean.y * 0.4).toFixed(2)}px, 0)`;
    };

    const frame = (now: number) => {
      raf = 0;
      const still = reduce.matches;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const sr = section.getBoundingClientRect();
      shown = still ? 1 : dt > 0 ? approach(shown, wanted(sr.top), dt) : shown;
      if (!still) {
        leanTo(sr, dt);
        const local = pointer && fine.matches ? { x: pointer.x - sr.left, y: pointer.y - sr.top } : null;
        const age = ripple ? (now - ripple.at) / 1000 : Infinity;
        if (age >= RIPPLE_S) ripple = null;
        yieldTo(local, ripple && { x: ripple.x, y: ripple.y, age }, now / 1000, dt);
      }
      draw(shown, still ? 0 : now / 1000);
      if (near && !still) raf = requestAnimationFrame(frame);
      else last = 0;
    };
    function kick() {
      if (!raf) raf = requestAnimationFrame(frame);
    }

    const io = new IntersectionObserver(([e]) => {
      near = e.isIntersecting;
      if (near) kick();
    }, { rootMargin: '200px 0px' });
    io.observe(section);
    const ro = new ResizeObserver(relayout);
    ro.observe(section);
    const onMove = (e: PointerEvent) => {
      pointer = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
    };
    const onLeave = () => { pointer = null; };
    // A press or tap anywhere but the button sends a ripple through the map.
    const onPress = (e: PointerEvent) => {
      if (reduce.matches || button.contains(e.target as Node)) return;
      const sr = section.getBoundingClientRect();
      ripple = { x: e.clientX - sr.left, y: e.clientY - sr.top, at: performance.now() };
      kick();
    };
    const onReduce = () => {
      if (reduce.matches) {
        lean.x = lean.y = 0;
        magnet.style.transform = '';
        if (label) label.style.transform = '';
      }
      kick();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    section.addEventListener('pointerdown', onPress, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', relayout);
    reduce.addEventListener('change', onReduce);
    void document.fonts?.ready.then(relayout);
    relayout();
    return () => {
      io.disconnect();
      ro.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      section.removeEventListener('pointerdown', onPress);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', relayout);
      reduce.removeEventListener('change', onReduce);
    };
    // The refs are each a stable useRef; the object round them is new
    // each render, so the effect names them one by one.
  }, [refs.section, refs.layer, refs.magnet, refs.button, refs.label]);
}
