/**
 * How a concept is drawn in Graph Mode: a soft blob with a low-frequency
 * wobble seeded by its id, so the same concept keeps the same outline (build
 * spec M17). Ported from the prototype's `blob`, `hs` and `rnd`.
 *
 * This is Graph Mode's own shape. The dashboard's blob (`lib/graph/
 * blobShape.ts`) is a different outline and is not touched.
 */

/** The prototype's string hash. */
export function hashId(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

/** The prototype's seeded generator (mulberry32). */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map<string, string>();
/** Outlines are cached per id and half-pixel radius; a zoom sweeps through a few hundred. */
const CACHE_MAX = 6000;

/** The blob's outline as an SVG path centred on (0, 0). */
export function blobPath(id: string, r: number): string {
  const key = `${id}|${Math.round(r * 2)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const w = Math.max(0.07, Math.min(0.13, 0.055 + 0.6 / Math.max(r, 1)));
  const R = seeded(hashId(id));
  const a2 = w * (0.5 + 0.5 * R()) * 0.62;
  const p2 = R() * 6.283;
  const a3 = w * (0.5 + 0.5 * R()) * 0.45;
  const p3 = R() * 6.283;
  const a4 = w * (0.5 + 0.5 * R()) * 0.3;
  const p4 = R() * 6.283;
  const pts: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const th = (i / 16) * 6.2832;
    const rr = r * (1 + a2 * Math.sin(2 * th + p2) + a3 * Math.sin(3 * th + p3) + a4 * Math.sin(4 * th + p4));
    pts.push([Math.cos(th) * rr, Math.sin(th) * rr]);
  }
  const z = pts[15];
  let d = `M${((z[0] + pts[0][0]) / 2).toFixed(1)},${((z[1] + pts[0][1]) / 2).toFixed(1)}`;
  for (let j = 0; j < 16; j++) {
    const a = pts[j];
    const b = pts[(j + 1) % 16];
    d += `Q${a[0].toFixed(1)},${a[1].toFixed(1)} ${((a[0] + b[0]) / 2).toFixed(1)},${((a[1] + b[1]) / 2).toFixed(1)}`;
  }
  d += "Z";
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, d);
  return d;
}
