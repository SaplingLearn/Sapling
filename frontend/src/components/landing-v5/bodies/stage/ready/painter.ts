/**
 * Writes one frame of the storyboard (scene.ts `frameAt`) onto the section's
 * elements: transform, opacity and clip-path, plus the custom properties the
 * map's and the page's CSS read, and the recording's cue (GuideRecording's
 * `data-rec`). Each write is skipped when its value has
 * not changed, so a held beat costs nothing.
 *
 * The morph's geometry is read from the page (measure.ts) once, before the
 * nodes move (on an idle frame after the map has settled, or on the first
 * frame that needs it), and again only after a resize. The puppets are then
 * placed once on the guide's space bar; each carries a copy of its node's
 * outline and its name rides beside it as a copy of the graph's own label
 * to the bar's key, so the
 * swap from the graph to the puppets (on the first moving frame) changes no
 * pixel. Per frame only transforms, clips and opacities change.
 *
 * Everything in the frame sits in one camera layer, moved each frame by
 * scene.ts `cameraAt` so what the morph shows stays centred in the frame;
 * the guide's page is read once, where it is laid out, at the top of its
 * recording.
 */
import { BEAT, S, cameraAt, frameAt, nameAt, puppetAt, puppetBox, type Play, type SceneFrame } from './scene';
import { measure, type Measured } from './measure';

const SVG = 'http://www.w3.org/2000/svg';

export type OnePart = 'frame' | 'camera' | 'lane' | 'page';
export type ManyParts = 'puppets' | 'bodies' | 'outlines' | 'names' | 'nameArt' | 'labels' | 'dots' | 'links';
type Parts = Record<OnePart, HTMLElement | null> & Record<ManyParts, (Element | null)[]>;

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** How close the map starts on Eigenvalues (the Grow close-up's scale over
 *  the course view's), before it pulls back. */
const CLOSE_UP = 2.1;

/** The arc's traveller lets its name go before it nears the page (so the
 *  name never crosses a landed section), and the name comes back in its
 *  section once it has landed. */
const SOLO_NAME_OUT: readonly [number, number] = [0.5, 0.68];

export function createPainter(ids: readonly string[], soloIndex: number, early = false, wide = false) {
  const parts = { frame: null, camera: null, lane: null, page: null, puppets: [], bodies: [], outlines: [], names: [], nameArt: [], labels: [], dots: [], links: [] } as Parts;
  const written = new WeakMap<object, Map<string, string>>();
  let entered = false;
  /** Where the close-up is centred: Eigenvalues' node, in the lane's own
   *  (unscaled) px, and the lane's centre. */
  let focus: { ox: number; oy: number; cx: number; cy: number } | null = null;
  let geo: (Measured & { land: { x: number; y: number }[]; shrink: number[]; frameH: number }) | null = null;
  let cue: Play | null = null;

  const set = (el: Element | null | undefined, prop: string, value: string) => {
    if (!el) return;
    const seen = written.get(el) ?? new Map<string, string>();
    if (seen.get(prop) === value) return;
    seen.set(prop, value);
    written.set(el, seen);
    (el as HTMLElement).style.setProperty(prop.startsWith('--') ? prop : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value);
  };
  /** Reads the morph's ends and places the puppets and the names, with the
   *  camera at rest and the recording at the page's top (the geometry is the
   *  layout's, not the moved layers'). */
  const place = () => {
    const b = parts.page;
    if (!parts.frame || !parts.lane || !b) return false;
    const cam = parts.camera;
    const moved = cam?.style.transform ?? '';
    const rec = b.style.getPropertyValue('--rec-on');
    if (cam) cam.style.transform = 'none';
    b.style.setProperty('--rec-on', '0');
    try {
      return placeAt(b);
    } finally {
      if (cam) cam.style.transform = moved;
      if (rec) b.style.setProperty('--rec-on', rec);
      else b.style.removeProperty('--rec-on');
    }
  };

  const placeAt = (b: HTMLElement) => {
    if (!parts.frame || !parts.lane) return false;
    const g = measure(parts.frame, parts.lane, b, ids);
    if (!g) return false;
    // Each name lands on its entry in the bar's key, at the key's size.
    const land = g.keys.map((k) => ({ x: k.x, y: k.y }));
    const shrink = g.keys.map((k, i) => k.h / (g.names[i].h || k.h));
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
      set(el, 'transformOrigin', '0 0');
      parts.nameArt[i]?.replaceChildren(n.text);
    });
    const frameH = parts.frame.clientHeight;
    geo = { ...g, land, shrink, frameH };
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
    // The puppets are the bar until the page around them is whole.
    const shown = f.swapped && f.page < 1 && geo !== null;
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
      // It gives way to the key's own text as the page comes in.
      const named = solo ? Math.max(riding * (1 - S(SOLO_NAME_OUT[0], SOLO_NAME_OUT[1], t)), f.soloName) : riding;
      set(el, 'opacity', `${r3(named * (1 - f.page))}`);
      const k = 1 + (geo.shrink[i] - 1) * t;
      set(el, 'transform', `translate3d(${r2(n.dx)}px, ${r2(n.dy)}px, 0) scale(${r3(k)})`);
      // The halo that keeps a name legible over the map's links goes as it
      // lands: in the key, it is a line of text.
      set(el, '--halo', `${r3(1 - t)}`);
    });
  };

  const paintGuide = (f: SceneFrame) => {
    set(parts.page, 'opacity', `${r3(f.page)}`);
    set(parts.page, '--rec-on', `${r3(f.rec)}`);
    if (parts.page && cue !== f.play) {
      cue = f.play;
      parts.page.dataset.rec = f.play;
    }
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
    /** Forget the geometry (a resize, a new page): read again when needed. */
    reset() {
      geo = null;
      focus = null;
      cue = null;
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
      const cam = geo ? cameraAt(geo.seats, geo.segments, geo.names, { top: 0, bottom: geo.frameH }, f, soloIndex, geo.frameH) : 0;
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

