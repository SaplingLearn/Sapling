/*
 * The constellation's points and lines (scene.ts): the sample semester's
 * concepts, each course's hub and its named concepts, and the unnamed
 * filler points round each course, seeded so the layout is the same on
 * every load; and their geometries, the hand-off's seats included.
 */
import * as THREE from 'three';
import { blobProfile } from '@/lib/graph/blobShape';
import type { MasteryTier } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH, SAMPLE_QUIZ } from '@/lib/landing/sampleCourse';
import { leadOf, type Seats } from './handOff';
import { pointColor, type ConstellationPalette, type PointKind } from './palette';
import { LINK_FRAGMENT, LINK_VERTEX, STAR_FRAGMENT, STAR_VERTEX } from './shaders';

// Shader constants, not page colours: WebGL takes numbers, so these greys
// (a point before mastery colours it; the hairlines) live here, as the
// app's MASTERY_PALETTE does, rather than as CSS tokens read at mount.
const NEUTRAL = '#A6AA9F';
const LINK = '#8F9488';

/** Where each course gathers, world units, left to right. */
const CENTRES: [number, number, number][] = [[-3.7, 0.45, 0.2], [0.1, -0.55, 0.9], [3.75, 0.6, -0.5]];
/** On a tall window (a phone held upright), top to bottom, in the order the
 *  phone's own semester map stands them (StageGraph), staggered left and
 *  right as the wide row is up and down. Each course keeps its own shape
 *  and depth: only where it gathers moves. (The picture used to be turned a
 *  quarter round instead, which turned every course on its side and its
 *  scroll-driven turn into a tumble; owner, 2026-12-10: "looks like it was
 *  just flipped".) */
const TALL_CENTRES: [number, number, number][] = [[-1.25, 3.05, 0.2], [1.2, 0, 0.9], [-1.0, -3.1, -0.5]];
/** Unnamed concepts round each course: with the named ones, about a hundred. */
const EXTRAS_PER_COURSE = 26;
/** Concepts that carry their name once the colours are in. */
const NAMED = new Set(['Recursion', 'Sorting', 'Hashing', 'Graphs', 'Vectors', 'Eigenvalues', 'Probability', 'Sampling']);

/** A point with no seat (shaders.ts `aSeat`, `aHubSeat`, `aSeatRing`). */
const NO_SEAT = [0, 0, -1];

export interface Star {
  home: THREE.Vector3;
  from: THREE.Vector3;
  size: number;
  /** What colours it once mastery does (./palette). */
  kind: PointKind;
  seed: number;
  course: number;
  /** The semester graph's node it is (fillers have none). */
  id?: string;
  label?: string;
  hub?: boolean;
}

/** The same layout on every load: a small seeded generator. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build() {
  const rand = seeded(11);
  const stars: Star[] = [];
  const links: { a: number; b: number; strength: number }[] = [];
  const indexOf = new Map<string, number>();
  const onShell = (centre: [number, number, number], near: number, far: number) => {
    const u = rand() * 2 - 1, phi = rand() * Math.PI * 2, r = near + rand() * (far - near);
    const flat = Math.sqrt(1 - u * u);
    return new THREE.Vector3(centre[0] + r * flat * Math.cos(phi), centre[1] + r * u * 0.82, centre[2] + r * flat * Math.sin(phi) * 0.75);
  };
  const scattered = () => new THREE.Vector3((rand() * 2 - 1) * 7.4, (rand() * 2 - 1) * 3.7, (rand() * 2 - 1) * 3.2);
  const tiers: MasteryTier[] = ['mastered', 'mastered', 'mastered', 'learning', 'learning', 'struggling', 'unexplored'];

  const courses = [...new Set(SAMPLE_GRAPH.nodes.map((n) => n.course_id))];
  courses.forEach((courseId, c) => {
    const centre = CENTRES[c % CENTRES.length];
    const members: number[] = [];
    for (const node of SAMPLE_GRAPH.nodes.filter((n) => n.course_id === courseId)) {
      indexOf.set(node.id, stars.length);
      if (node.is_subject_root) {
        stars.push({ home: new THREE.Vector3(...centre), from: scattered(), size: 0.36, kind: { tier: node.mastery_tier, hub: true, courseColor: node.color }, seed: rand(), course: c, id: node.id, hub: true, label: node.name.split(' - ')[0] });
        continue;
      }
      members.push(stars.length);
      stars.push({
        home: onShell(centre, 1.1, 2.0), from: scattered(), size: 0.15 + node.mastery_score * 0.1,
        kind: { tier: node.mastery_tier, courseColor: node.color }, seed: rand(), course: c, id: node.id, label: NAMED.has(node.name) ? node.name : undefined,
      });
    }
    for (let i = 0; i < EXTRAS_PER_COURSE; i++) {
      const at = stars.length;
      // (In this order: the seeded draws are the layout.)
      stars.push({
        home: onShell(centre, 1.5, 3.1), from: scattered(), size: 0.06 + rand() * 0.06,
        kind: { tier: tiers[Math.floor(rand() * tiers.length)], filler: true, courseColor: '' }, seed: rand(), course: c,
      });
      // Each joins the nearest concept of its course, some a second one.
      const byDistance = [...members].sort((p, q) => stars[p].home.distanceTo(stars[at].home) - stars[q].home.distanceTo(stars[at].home));
      links.push({ a: at, b: byDistance[0], strength: 0.42 });
      if (rand() < 0.3) links.push({ a: at, b: byDistance[1], strength: 0.3 });
      members.push(at);
    }
  });
  for (const edge of SAMPLE_GRAPH.edges) {
    const a = indexOf.get(edge.source), b = indexOf.get(edge.target);
    if (a === undefined || b === undefined) continue;
    links.push({ a, b, strength: edge.relationship_type === 'prerequisite' ? 0.8 : 0.34 });
  }
  return { stars, links };
}

export const { stars: STARS, links: LINKS } = build();

/** Each point's place in the wide row, as built. */
const WIDE = STARS.map((s) => ({ home: s.home.clone(), from: s.from.clone() }));

/** The arrangement the points are in (see `arrange`). */
let tallNow = false;

/** A point's place for the window's shape: the wide row as built, or on a
 *  tall window its course moved to TALL_CENTRES (its offset from its
 *  course's centre kept), and the scatter it gathers from turned to stand
 *  up the window as it lies across the wide one. */
function placeFor(i: number, tall: boolean) {
  const { home, from } = WIDE[i];
  if (!tall) return { home: home.clone(), from: from.clone() };
  const c = STARS[i].course % CENTRES.length;
  const [wx, wy, wz] = CENTRES[c];
  const [tx, ty, tz] = TALL_CENTRES[c];
  return {
    home: new THREE.Vector3(home.x - wx + tx, home.y - wy + ty, home.z - wz + tz),
    from: new THREE.Vector3(from.y, from.x, from.z),
  };
}

/** How far the points reach from the picture's middle, world units, in
 *  the arrangement they are in: for fitting the picture to the window. */
export function reach() {
  return STARS.reduce((r, p) => ({ x: Math.max(r.x, Math.abs(p.home.x)), y: Math.max(r.y, Math.abs(p.home.y)) }), { x: 0, y: 0 });
}

/** The colour wave's sweep (0..1): left to right across the wide row, top
 *  to bottom down the tall one. */
function waveOf(s: Star, tall: boolean) {
  const spread = STARS.reduce((m, p) => Math.max(m, Math.abs(tall ? p.home.y : p.home.x)), 1);
  return tall ? (1 - s.home.y / spread) / 2 : (s.home.x / spread + 1) / 2;
}

/** How far a point's outline leaves its circle (lib/graph/blobShape
 *  wobbleFor): a hub, drawn large, less. */
const WOBBLE = { hub: 0.08, point: 0.12 };

/** Each point's own hand-drawn outline, as a seat's (handOff.ts Seat
 *  `blob`: a2, p2, a3, p3, a4, p4), seeded by its node's id as the real
 *  graph seeds it, so a named point keeps its shape onto its seat. */
const OWN_BLOBS = STARS.map((s, i) => {
  const p = blobProfile(s.id ?? `constellation-filler:${i}`, s.hub ? WOBBLE.hub : WOBBLE.point);
  return [p.a2, p.p2, p.a3, p.p3, p.a4, p.p4];
});

/** Each course's hub, by course. */
export const HUBS = STARS.filter((s) => s.hub).reduce<Star[]>((all, s) => {
  all[s.course] = s;
  return all;
}, []);

/** Whether a line joins a filler point (it goes with the fillers). */
export const isFillerLink = (l: { a: number; b: number }) => Boolean(STARS[l.a].kind.filler || STARS[l.b].kind.filler);

/** The stars that carry a name, in the order the page renders their labels. */
/** The names, in order; `lead`: the concept the page follows (the real
 *  graph sets its name in semibold). */
export const CONSTELLATION_LABELS = STARS.filter((s) => s.label).map((s) => ({ text: s.label as string, hub: Boolean(s.hub), lead: s.id === SAMPLE_QUIZ.conceptId }));

/** A hex colour as the three numbers the screen shows (these shaders write
 *  straight to the canvas; see tree/floatingDots.ts). */
function screenRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Each line's end colours (0..255) as the finished map draws them (the
 *  shaders' link colour, all colour in), for the hand-off's own layer. */
export function linkInks(palette: ConstellationPalette): [number[], number[]][] {
  const grey = screenRgb(LINK);
  const ink = (s: Star) => screenRgb(pointColor(s.kind, palette)).map((v, i) => Math.round((grey[i] + (v - grey[i]) * 0.8) * 255));
  return LINKS.map((l) => [ink(STARS[l.a]), ink(STARS[l.b])]);
}

function geometries(palette: ConstellationPalette) {
  const count = STARS.length;
  const wave = (s: Star) => waveOf(s, tallNow);
  const fill = (width: number, read: (s: Star, i: number) => number[]) => {
    const out = new Float32Array(count * width);
    STARS.forEach((s, i) => out.set(read(s, i), i * width));
    return out;
  };
  const stars = new THREE.BufferGeometry();
  stars.setAttribute('position', new THREE.BufferAttribute(fill(3, (s) => s.home.toArray()), 3));
  stars.setAttribute('aFrom', new THREE.BufferAttribute(fill(3, (s) => s.from.toArray()), 3));
  const colorOf = (s: Star) => screenRgb(pointColor(s.kind, palette));
  stars.setAttribute('aColor', new THREE.BufferAttribute(fill(3, colorOf), 3));
  // Size, seed, colour wave, ring: one attribute (a GPU has few to spare).
  const star = (s: Star) => [s.size, s.seed, wave(s), s.label ? 1 : 0];
  stars.setAttribute('aStar', new THREE.BufferAttribute(fill(4, star), 4));
  stars.setAttribute('aSeat', new THREE.BufferAttribute(fill(3, () => NO_SEAT), 3));
  stars.setAttribute('aHub', new THREE.BufferAttribute(fill(3, (s) => (HUBS[s.course] ?? s).home.toArray()), 3));
  stars.setAttribute('aHubSeat', new THREE.BufferAttribute(fill(3, () => NO_SEAT), 3));
  stars.setAttribute('aSeatRing', new THREE.BufferAttribute(fill(3, () => NO_SEAT), 3));
  stars.setAttribute('aLead', new THREE.BufferAttribute(fill(1, () => [1]), 1));
  stars.setAttribute('aBlobA', new THREE.BufferAttribute(fill(3, (_, i) => [OWN_BLOBS[i][0], OWN_BLOBS[i][2], OWN_BLOBS[i][4]]), 3));
  stars.setAttribute('aBlobP', new THREE.BufferAttribute(fill(3, (_, i) => [OWN_BLOBS[i][1], OWN_BLOBS[i][3], OWN_BLOBS[i][5]]), 3));

  const ends = LINKS.flatMap((l) => [STARS[l.a], STARS[l.b]]);
  const perEnd = (width: number, read: (s: Star, link: number) => number[]) => {
    const out = new Float32Array(ends.length * width);
    ends.forEach((s, i) => out.set(read(s, i >> 1), i * width));
    return out;
  };
  const order = seeded(5);
  const linkOrder = LINKS.map(() => order());
  const links = new THREE.BufferGeometry();
  links.setAttribute('position', new THREE.BufferAttribute(perEnd(3, (s) => s.home.toArray()), 3));
  links.setAttribute('aFrom', new THREE.BufferAttribute(perEnd(3, (s) => s.from.toArray()), 3));
  links.setAttribute('aColor', new THREE.BufferAttribute(perEnd(3, colorOf), 3));
  links.setAttribute('aSeed', new THREE.BufferAttribute(perEnd(1, (s) => [s.seed]), 1));
  links.setAttribute('aWave', new THREE.BufferAttribute(perEnd(1, (s) => [wave(s)]), 1));
  links.setAttribute('aOrder', new THREE.BufferAttribute(perEnd(1, (_, l) => [linkOrder[l]]), 1));
  links.setAttribute('aStrength', new THREE.BufferAttribute(perEnd(1, (_, l) => [LINKS[l].strength]), 1));
  links.setAttribute('aSeat', new THREE.BufferAttribute(perEnd(3, () => NO_SEAT), 3));
  links.setAttribute('aHub', new THREE.BufferAttribute(perEnd(3, (s) => (HUBS[s.course] ?? s).home.toArray()), 3));
  links.setAttribute('aHubSeat', new THREE.BufferAttribute(perEnd(3, () => NO_SEAT), 3));
  links.setAttribute('aLead', new THREE.BufferAttribute(perEnd(1, () => [1]), 1));
  // A line to a filler point goes with the fillers.
  links.setAttribute('aFiller', new THREE.BufferAttribute(perEnd(1, (_, l) => [isFillerLink(LINKS[l]) ? 1 : 0]), 1));
  return { stars, links, ends };
}

/** Writes each point's seat, its course hub's, its ring, its outline and
 *  its lead (./handOff leadOf; and each line end's seat, hub's and lead)
 *  into the geometries. */
export function writeSeats(stars: THREE.BufferGeometry, links: THREE.BufferGeometry, ends: readonly Star[], seats: Seats | null) {
  const seatOf = (s: Star) => (s.id ? seats?.nodes.get(s.id) : undefined);
  const hubSeatOf = (s: Star) => {
    const hub = HUBS[s.course];
    return hub ? seatOf(hub) : undefined;
  };
  const put = (attr: THREE.BufferAttribute, list: readonly Star[], read: (s: Star) => [number, number, number] | null) => {
    list.forEach((s, i) => {
      const v = read(s);
      attr.setXYZ(i, v?.[0] ?? 0, v?.[1] ?? 0, v ? v[2] : -1);
    });
    attr.needsUpdate = true;
  };
  const seat = (s: Star): [number, number, number] | null => {
    const at = seatOf(s);
    return at ? [at.x, at.y, at.r] : null;
  };
  const hubSeat = (s: Star): [number, number, number] | null => {
    const at = hubSeatOf(s);
    return at ? [at.x, at.y, at.r] : null;
  };
  const ring = (s: Star): [number, number, number] | null => {
    const at = seatOf(s)?.ring;
    return at ? [at.r, at.half, at.alpha] : null;
  };
  const attr = (g: THREE.BufferGeometry, name: string) => g.getAttribute(name) as THREE.BufferAttribute;
  put(attr(stars, 'aSeat'), STARS, seat);
  put(attr(stars, 'aHubSeat'), STARS, hubSeat);
  put(attr(stars, 'aSeatRing'), STARS, ring);
  put(attr(links, 'aSeat'), ends, seat);
  put(attr(links, 'aHubSeat'), ends, hubSeat);
  // Each seated mark's outline (the real graph's hand-drawn one), else
  // the point's own.
  const blob = (s: Star, i: number, from: number): [number, number, number] => {
    const b = seatOf(s)?.blob ?? OWN_BLOBS[i];
    return [b[from], b[from + 2], b[from + 4]];
  };
  const blobA = attr(stars, 'aBlobA'), blobP = attr(stars, 'aBlobP');
  STARS.forEach((s, i) => {
    blobA.setXYZ(i, ...blob(s, i, 0));
    blobP.setXYZ(i, ...blob(s, i, 1));
  });
  blobA.needsUpdate = blobP.needsUpdate = true;
  for (const [g, list] of [[stars, STARS], [links, ends]] as const) {
    const lead = attr(g, 'aLead');
    list.forEach((s, i) => lead.setX(i, leadOf(Boolean(s.hub), Boolean(seatOf(s)?.label))));
    lead.needsUpdate = true;
  }
}

/** The points and the lines, their materials (one set of shared uniforms:
 *  shaders.ts), added to `turn`. */
/**
 * Puts the points in the arrangement for the window's shape (`tall`: a
 * window taller than wide) and rewrites what the geometries hold of it:
 * each point's place, the scatter it gathers from, its hub's place and its
 * colour wave, for the points and for each line's ends. Nothing is written
 * when the arrangement is already that one.
 */
export function arrange(starGeom: THREE.BufferGeometry, linkGeom: THREE.BufferGeometry, ends: readonly Star[], tall: boolean) {
  if (tall === tallNow) return;
  tallNow = tall;
  STARS.forEach((s, i) => {
    const { home, from } = placeFor(i, tall);
    s.home.copy(home);
    s.from.copy(from);
  });
  const hubOf = (s: Star) => (HUBS[s.course] ?? s).home;
  const write = (geom: THREE.BufferGeometry, name: string, list: readonly Star[], read: (s: Star) => number[]) => {
    const attr = geom.getAttribute(name) as THREE.BufferAttribute;
    list.forEach((s, i) => attr.array.set(read(s), i * attr.itemSize));
    attr.needsUpdate = true;
  };
  write(starGeom, 'position', STARS, (s) => s.home.toArray());
  write(starGeom, 'aFrom', STARS, (s) => s.from.toArray());
  write(starGeom, 'aHub', STARS, (s) => hubOf(s).toArray());
  const packed = starGeom.getAttribute('aStar') as THREE.BufferAttribute;
  STARS.forEach((s, i) => packed.setZ(i, waveOf(s, tall)));
  packed.needsUpdate = true;
  write(linkGeom, 'position', ends, (s) => s.home.toArray());
  write(linkGeom, 'aFrom', ends, (s) => s.from.toArray());
  write(linkGeom, 'aHub', ends, (s) => hubOf(s).toArray());
  write(linkGeom, 'aWave', ends, (s) => [waveOf(s, tall)]);
  starGeom.computeBoundingSphere();
  linkGeom.computeBoundingSphere();
}

export function meshes(palette: ConstellationPalette, turn: THREE.Group) {
  const { stars: starGeom, links: linkGeom, ends } = geometries(palette);
  const shared = {
    uGather: { value: 0 }, uTime: { value: 0 }, uColor: { value: 0 }, uBob: { value: 1 },
    uView: { value: new THREE.Vector2(1, 1) }, uFlat: { value: 0 }, uFillers: { value: 0 },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uAppear: { value: 0 }, uPixels: { value: 1 }, uDpr: { value: 1 }, uNeutral: { value: new THREE.Vector3(...screenRgb(NEUTRAL)) } },
    vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, transparent: true, depthWrite: false,
  });
  const linkMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uLinks: { value: 0 }, uLines: { value: 0 }, uNeutral: { value: new THREE.Vector3(...screenRgb(LINK)) } },
    vertexShader: LINK_VERTEX, fragmentShader: LINK_FRAGMENT, transparent: true, depthWrite: false,
  });
  const lines = new THREE.LineSegments(linkGeom, linkMat);
  // Each course's hub drawn last, over the concepts that pass it.
  starGeom.setIndex([...STARS.keys()].sort((a, b) => Number(Boolean(STARS[a].hub)) - Number(Boolean(STARS[b].hub))));
  const points = new THREE.Points(starGeom, starMat);
  lines.frustumCulled = false;
  points.frustumCulled = false;
  turn.add(lines);
  turn.add(points);
  return { starGeom, linkGeom, ends, shared, starMat, linkMat };
}
