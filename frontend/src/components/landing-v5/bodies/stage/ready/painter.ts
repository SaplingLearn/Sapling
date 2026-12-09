/**
 * Writes one frame of the storyboard (scene.ts `frameAt`) onto the section's
 * elements: transform, opacity and clip-path, plus two custom properties the
 * map's and the panel's CSS read. Each write is skipped when its value has
 * not changed, so a held beat costs nothing.
 *
 * The morph's geometry is read from the page (measure.ts) once, before the
 * nodes move (on an idle frame after the map has settled, or on the first
 * frame that needs it), and again only after a resize. The puppets are then
 * placed once on their segments; each carries a copy of its node's outline
 * and its name rides beside it as a copy of the graph's own label, so the
 * swap from the graph to the puppets (on the first moving frame) changes no
 * pixel. Per frame only transforms, clips and opacities change.
 *
 * Everything in the frame sits in one camera layer, moved each frame by
 * scene.ts `cameraAt` so what the morph shows stays centred in the frame;
 * the guide's panel (the assembly) is read once, where it is laid out.
 */
import { BEAT, S, cameraAt, frameAt, layoutNames, nameAt, puppetAt, puppetBox, type Block, type SceneFrame } from './scene';
import { measure, type Measured } from './measure';

const SVG = 'http://www.w3.org/2000/svg';

export type OnePart = 'frame' | 'camera' | 'lane' | 'panel' | 'assembly' | 'top' | 'foot';
export type ManyParts = 'puppets' | 'bodies' | 'outlines' | 'names' | 'nameArt' | 'tiers' | 'labels' | 'dots' | 'links';
type Parts = Record<OnePart, HTMLElement | null> & Record<ManyParts, (Element | null)[]>;

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Room under the bar before the names (px) and between two rows. */
const NAME_GAP = 10;
const ROW_GAP = 8;

/** How close the map starts on Eigenvalues (the Grow close-up's scale over
 *  the course view's), before it pulls back. */
const CLOSE_UP = 2.1;

/** The arc's traveller lets its name go before it nears the bar (so the
 *  name never crosses a landed segment), and the name comes back under its
 *  slot, with its tier, once it has landed. */
const SOLO_NAME_OUT: readonly [number, number] = [0.5, 0.68];

/** The least air (px) the guide's page keeps over and under it in the
 *  frame; a part that would take it is left out (`fits`). */
const PAGE_AIR = 28;

/** How far the page's parts reach past the panel (`block`), given the
 *  frame's height: the takeaways are left out first, then the title, until
 *  what is left fits with PAGE_AIR over and under it. */
export function fits(block: Block, above: number, below: number, frameH: number): { above: number; below: number } {
  const room = frameH - 2 * PAGE_AIR - (block.bottom - block.top);
  if (above + below <= room) return { above, below };
  if (above <= room) return { above, below: 0 };
  return { above: 0, below: 0 };
}

export function createPainter(ids: readonly string[], soloIndex: number, early = false, wide = false) {
  const parts = { frame: null, camera: null, lane: null, panel: null, assembly: null, top: null, foot: null, puppets: [], bodies: [], outlines: [], names: [], nameArt: [], tiers: [], labels: [], dots: [], links: [] } as Parts;
  const written = new WeakMap<object, Map<string, string>>();
  let entered = false;
  /** Where the close-up is centred: Eigenvalues' node, in the lane's own
   *  (unscaled) px, and the lane's centre. */
  let focus: { ox: number; oy: number; cx: number; cy: number } | null = null;
  let geo: (Measured & { land: { x: number; y: number }[]; block: Block; frameH: number }) | null = null;

  const set = (el: Element | null | undefined, prop: string, value: string) => {
    if (!el) return;
    const seen = written.get(el) ?? new Map<string, string>();
    if (seen.get(prop) === value) return;
    seen.set(prop, value);
    written.set(el, seen);
    (el as HTMLElement).style.setProperty(prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value);
  };
  const barOf = () => parts.panel?.querySelector<HTMLElement>('[data-testid="guide-space-bar"] [role="img"]') ?? null;

  /** The guide's panel where it is laid out, in the frame's px (the bar's
   *  top down to the caption's foot). */
  const blockOf = (bar: Measured['bar'], frameH: number): Block => {
    const asm = parts.assembly?.getBoundingClientRect();
    const fr = parts.frame?.getBoundingClientRect();
    if (!asm || !fr) return { top: bar.top, bottom: bar.bottom };
    const y0 = fr.top + (parts.frame?.clientTop ?? 0);
    const top = asm.top - y0;
    const block = { top: Math.min(top, bar.top), bottom: top + asm.height };
    // The page's parts, laid out (unseen) over and under the panel, read
    // from their layout boxes (their own rise is a transform).
    const t = parts.top;
    const b = parts.foot;
    const above = t?.offsetHeight ? top - block.top - t.offsetTop : 0;
    const below = b?.offsetHeight ? b.offsetTop + b.offsetHeight - asm.height : 0;
    return { ...block, ...fits(block, above, below, frameH) };
  };

  /** Reads the morph's ends and places the puppets and the names, with the
   *  camera at rest (the geometry is the layout's, not the moved layer's). */
  const place = () => {
    const b = barOf();
    if (!parts.frame || !parts.lane || !b) return false;
    const cam = parts.camera;
    const moved = cam?.style.transform ?? '';
    if (cam) cam.style.transform = 'none';
    try {
      return placeAt(b);
    } finally {
      if (cam) cam.style.transform = moved;
    }
  };

  const placeAt = (b: HTMLElement) => {
    if (!parts.frame || !parts.lane) return false;
    const g = measure(parts.frame, parts.lane, b, ids);
    if (!g) return false;
    const tierH = Math.max(0, ...parts.tiers.map((t) => t?.getBoundingClientRect().height ?? 0));
    const nameH = Math.max(...g.names.map((n) => n.h));
    const sizes = g.names.map((n, i) => ({ w: Math.max(n.w, parts.tiers[i]?.getBoundingClientRect().width ?? 0), h: n.h }));
    const rowH = nameH + tierH + ROW_GAP;
    const { at, rows } = layoutNames(g.segments, sizes, g.bar.bottom + NAME_GAP, g.bar.left, g.bar.right, rowH);
    const land = at;
    const zoom = (b as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    set(parts.panel, '--md-lab', `${r2((rows * rowH + 4) / zoom)}px`);
    parts.puppets.forEach((el, i) => {
      if (!el) return;
      const box = puppetBox(g.seats[i], g.segments[i]);
      set(el, 'left', `${box.x}px`);
      set(el, 'top', `${box.y}px`);
      set(el, 'width', `${box.w}px`);
      set(el, 'height', `${box.h}px`);
      set(parts.bodies[i], 'backgroundColor', g.segments[i].fill);
      const art = parts.outlines[i];
      if (art) {
        const wrap = document.createElementNS(SVG, 'g');
        wrap.setAttribute('transform', `translate(${box.w / 2} ${box.h / 2})`);
        wrap.appendChild(g.outlines[i]);
        art.replaceChildren(wrap);
      }
    });
    parts.names.forEach((el, i) => {
      if (!el) return;
      const n = g.names[i];
      set(el, 'left', `${r2(n.x)}px`);
      set(el, 'top', `${r2(n.y)}px`);
      set(el, 'width', `${r2(n.w)}px`);
      set(el, 'height', `${r2(n.h)}px`);
      parts.nameArt[i]?.replaceChildren(n.text);
    });
    const frameH = parts.frame.clientHeight;
    geo = { ...g, land, block: blockOf(g.bar, frameH), frameH };
    return true;
  };

  /** Eigenvalues' node in the lane, whatever scale the lane is drawn at
   *  now (its box over its layout size gives the scale). */
  const readFocus = () => {
    const lane = parts.lane;
    const id = ids.find((d) => d.endsWith('Eigenvalues')) ?? ids[0];
    const mark = lane?.querySelector(`[data-testid="graph-node"][data-node-id="${CSS.escape(id)}"] [data-testid="graph-node-circle"]`);
    if (!lane || !mark || !lane.offsetWidth) return;
    const lr = lane.getBoundingClientRect();
    const mr = mark.getBoundingClientRect();
    const k = lr.width / lane.offsetWidth;
    if (!mr.width || !k) return;
    focus = {
      ox: (mr.left + mr.width / 2 - lr.left) / k,
      oy: (mr.top + mr.height / 2 - lr.top) / k,
      cx: lane.offsetWidth / 2,
      cy: lane.offsetHeight / 2,
    };
  };

  /** The lane: its draw-in and the pull-back from Eigenvalues' close-up. */
  const paintLane = (f: SceneFrame) => {
    set(parts.lane, 'opacity', `${r3(f.lane)}`);
    set(parts.lane, '--md-rest', `${r3(f.rest)}`);
    if (f.pull > 0 && f.lane > 0 && !focus) readFocus();
    if (!focus || f.pull <= 0) {
      set(parts.lane, 'transform', 'none');
      return;
    }
    const k = 1 + (CLOSE_UP - 1) * f.pull;
    set(parts.lane, 'transformOrigin', `${r2(focus.ox)}px ${r2(focus.oy)}px`);
    set(parts.lane, 'transform', `translate3d(${r2((focus.cx - focus.ox) * f.pull)}px, ${r2((focus.cy - focus.oy) * f.pull)}px, 0) scale(${r3(k)})`);
  };

  const paintMorph = (f: SceneFrame) => {
    const shown = f.swapped && !f.bar && geo !== null;
    parts.puppets.forEach((el, i) => {
      if (!el) return;
      if (!shown || !geo) return set(el, 'opacity', '0');
      const solo = i === soloIndex;
      const pz = puppetAt(geo.seats[i], geo.segments[i], solo ? f.arc : f.fall, solo);
      set(el, 'opacity', '1');
      set(el, 'transform', `translate3d(${r2(pz.dx)}px, ${r2(pz.dy)}px, 0)`);
      set(parts.bodies[i], 'opacity', `${r3(pz.body)}`);
      set(parts.bodies[i], 'clipPath', `inset(${r2(pz.inset.top)}px ${r2(pz.inset.right)}px ${r2(pz.inset.bottom)}px ${r2(pz.inset.left)}px round ${r2(pz.round)}px)`);
      set(parts.outlines[i], 'opacity', `${r3(pz.outline)}`);
    });
    parts.names.forEach((el, i) => {
      if (!el) return;
      if (!f.swapped || !geo) return set(el, 'opacity', '0');
      const solo = i === soloIndex;
      const t = solo ? f.arc : f.fall;
      const n = nameAt(geo.seats[i], geo.segments[i], geo.names[i], geo.land[i], t, solo);
      const a = geo.names[i].alpha;
      const riding = a + (1 - a) * t;
      set(el, 'opacity', `${r3(solo ? Math.max(riding * (1 - S(SOLO_NAME_OUT[0], SOLO_NAME_OUT[1], t)), f.tiersArc) : riding)}`);
      set(el, 'transform', `translate3d(${r2(n.dx)}px, ${r2(n.dy)}px, 0)`);
      const tier = solo ? f.tiersArc : f.tiersFall;
      set(parts.tiers[i], 'opacity', `${r3(tier)}`);
      set(parts.tiers[i], 'transform', `translate3d(0, ${r2(4 * (1 - tier))}px, 0)`);
    });
  };

  const paintGuide = (f: SceneFrame) => {
    set(barOf(), 'opacity', f.bar ? '1' : '0');
    set(parts.panel, '--md-head', `${r3(f.head)}`);
    // The page's parts rise 8 px into place as they come in; a part the
    // frame has no room for stays out.
    const fit = geo?.block;
    [parts.top, parts.foot].forEach((el, i) => {
      const shown = fit && (i === 0 ? fit.above : fit.below) ? f.page[i] : 0;
      set(el, 'opacity', `${r3(shown)}`);
      set(el, 'transform', `translate3d(0, ${r2(8 * (1 - shown))}px, 0)`);
    });
  };

  return {
    attach(k: OnePart, el: HTMLElement | null) {
      parts[k] = el;
    },
    attachAt(k: ManyParts, i: number, el: Element | null) {
      parts[k][i] = el;
    },
    frame: () => parts.frame,
    /** Read the geometry now, if it is not read (an idle frame). */
    prepare() {
      if (!geo) place();
    },
    /** Forget the geometry (a resize, a new bar): read again when needed. */
    reset() {
      geo = null;
      focus = null;
    },
    paint(p: number) {
      const f = frameAt(p, early, wide);
      // The lane first: the read below meets it at its own scale.
      paintLane(f);
      // Read on entering the pin (cheap: no outline walking), so a map that
      // moved since an early read is met where it is.
      if (p > BEAT.isolate[0] && (!geo || !entered)) entered = place();
      else if (p <= BEAT.isolate[0]) entered = false;
      if (parts.lane) parts.lane.toggleAttribute('data-swapped', f.swapped && geo !== null);
      paintMorph(f);
      paintGuide(f);
      const cam = geo ? cameraAt(geo.seats, geo.segments, geo.names, geo.block, f, soloIndex, geo.frameH) : 0;
      set(parts.camera, 'transform', cam ? `translate3d(0, ${r2(cam)}px, 0)` : 'none');
      parts.labels.forEach((el, i) => {
        set(el, 'opacity', `${r3(f.labels[i])}`);
        if (!wide) set(el, 'transform', `translate3d(0, ${r2(f.lift[i])}px, 0)`);
      });
      parts.dots.forEach((el, i) => set(el, 'opacity', `${r3(f.dots[i])}`));
      parts.links.forEach((el, i) => set(el, 'transform', `scaleX(${r3(f.links[i])})`));
    },
  };
}

