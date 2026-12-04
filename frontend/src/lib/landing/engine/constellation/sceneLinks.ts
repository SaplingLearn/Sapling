/*
 * The hand-off's own layer for the named lines (scene.ts): a 2D canvas
 * under the scene's, made on the first hand-off. The scene's lines are
 * hairlines; the frame's real graph draws its links wider, fainter and in
 * gradients from one node's colour to the other's, some dotted. So once
 * the page takes the picture (`lines`), the lines between the semester's
 * own concepts are drawn here instead, as the scene drew them, and turn
 * into the real links as their ends slide onto their seats (`flat`): their
 * ends onto the real ends, their width, opacity, colours and dashes onto
 * the real ones. A scene line the real graph does not draw fades with the
 * fillers; a real link the scene has no line for comes in as the points
 * land. The real graph can then take over with nothing to see change.
 */
import { lerp, mapPoint, type Point, type SceneHandOff, type SeatLink, type Seats } from './handOff';

/** One named line this frame: its ends (carried, before the slide onto
 *  the seats), its opacity and end colours as the scene draws it. */
export interface LineNow {
  a: Point;
  b: Point;
  /** Each end's slide bowing round its hub (handOff.ts bowAt). */
  bowA?: Point;
  bowB?: Point;
  /** How far each end has slid onto its seat (handOff.ts slidOf). */
  slidA?: number;
  slidB?: number;
  alpha: number;
  colors: [number[], number[]];
}

interface Pair {
  /** Scene line index (or -1: a real link the scene has no line for). */
  line: number;
  real: SeatLink | null;
}

const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
const mixColor = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(lerp(v, b[i], t)));

/** The layer, in `container` under `under` (the scene's canvas). `ids`:
 *  each scene line's two node ids (null: a filler's line, not drawn here). */
export function lineLayer(container: HTMLElement, under: HTMLElement, ids: readonly ([string, string] | null)[]) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
  container.insertBefore(canvas, under);
  const ctx = canvas.getContext('2d');
  let pairs: Pair[] = [];
  let dpr = 1;
  let blank = true;
  /** Whether the real graph's links are known (else every line stays). */
  let known = false;

  const stroke = (from: Point, to: Point, width: number, colors: [number[], number[]], alpha: number, dash: number[]) => {
    if (!ctx || alpha < 0.003) return;
    const g = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    g.addColorStop(0, rgba(colors[0], alpha));
    g.addColorStop(1, rgba(colors[1], alpha));
    ctx.strokeStyle = g;
    ctx.lineWidth = width;
    ctx.lineCap = dash.length ? 'round' : 'butt';
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  /** A real link where the real picture stands now (`k`: its scale; its
   *  width and dashes at their landed size, never larger on the way). */
  const placed = (l: SeatLink, k: number, hand: SceneHandOff): SeatLink => ({
    ...l, from: mapPoint(l.from, hand.seatMap), to: mapPoint(l.to, hand.seatMap), width: l.width * Math.min(1, k), dash: l.dash.map((d) => d * Math.min(1, k)),
  });

  /** A scene line on its way to its real link (or fading, with none). */
  const drawPair = (p: Pair, now: LineNow | undefined, hand: SceneHandOff) => {
    const real = p.real && placed(p.real, hand.seatMap.scale, hand);
    const t = hand.flat;
    if (!now && real) {
      // A real link the scene has no line for: comes in as the points land.
      stroke(real.from, real.to, real.width, real.colors, real.alpha * hand.lines * Math.max(0, t - 0.6) / 0.4, real.dash);
      return;
    }
    if (!now) return;
    if (!real) {
      stroke(now.a, now.b, 1, now.colors, now.alpha * hand.lines * (known ? hand.fillers : 1), []);
      return;
    }
    const ta = now.slidA ?? t, tb = now.slidB ?? t;
    const from = { x: lerp(now.a.x, real.from.x, ta) + (now.bowA?.x ?? 0), y: lerp(now.a.y, real.from.y, ta) + (now.bowA?.y ?? 0) };
    const to = { x: lerp(now.b.x, real.to.x, tb) + (now.bowB?.x ?? 0), y: lerp(now.b.y, real.to.y, tb) + (now.bowB?.y ?? 0) };
    const colors: [number[], number[]] = [mixColor(now.colors[0], real.colors[0], t), mixColor(now.colors[1], real.colors[1], t)];
    const alpha = lerp(now.alpha, real.alpha, t) * hand.lines;
    const width = lerp(1, real.width, t);
    // A dotted real link: the solid line gives way to the dotted one.
    if (real.dash.length) {
      stroke(from, to, width, colors, alpha * (1 - t), []);
      stroke(from, to, width, colors, alpha * t, real.dash);
    } else stroke(from, to, width, colors, alpha, []);
  };

  const layer = {
    canvas,
    resize(width: number, height: number, ratio: number) {
      dpr = ratio;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      blank = true;
    },
    /** Pairs each scene line with the real link between the same nodes. */
    seat(seats: Seats | null) {
      known = Boolean(seats);
      const byKey = new Map<string, SeatLink>();
      for (const l of seats?.links ?? []) byKey.set(`${l.a}|${l.b}`, l);
      const used = new Set<SeatLink>();
      pairs = [];
      ids.forEach((pair, line) => {
        if (!pair) return;
        const fwd = byKey.get(`${pair[0]}|${pair[1]}`);
        const back = fwd ? undefined : byKey.get(`${pair[1]}|${pair[0]}`);
        // The real link's ends in this line's order (a, then b).
        const real = fwd ?? (back ? { ...back, from: back.to, to: back.from, colors: [back.colors[1], back.colors[0]] as [number[], number[]] } : null);
        if (fwd) used.add(fwd);
        if (back) used.add(back);
        pairs.push({ line, real });
      });
      for (const l of seats?.links ?? []) if (!used.has(l)) pairs.push({ line: -1, real: l });
    },
    /** Draws this frame: `lines[i]`, scene line i as the scene has it. */
    draw(hand: SceneHandOff | null, lines: ReadonlyMap<number, LineNow>) {
      if (!ctx) return;
      if (!hand || !hand.drawn || hand.lines <= 0) {
        if (!blank) ctx.clearRect(0, 0, canvas.width, canvas.height);
        blank = true;
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      blank = false;
      for (const p of pairs) drawPair(p, p.line >= 0 ? lines.get(p.line) : undefined, hand);
    },
    /** The lines the layer draws (the others stay with the scene). */
    drawn(line: number) {
      return Boolean(ids[line]);
    },
    dispose() {
      canvas.remove();
    },
  };
  layer.seat(null);
  return layer;
}
