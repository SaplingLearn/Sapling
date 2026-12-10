/**
 * The upload dialog's small tree: where each concept sits, and which concepts
 * it shows.
 *
 * Fixed positions, no simulation. The course is the centre; the first eight
 * concepts are named "leaves" on an outer ellipse, the next sixteen are
 * unnamed "buds" on two inner ellipses, and anything past that is counted,
 * not drawn. Leaf angles sit halfway between bud angles, so a leaf's link
 * never runs through a bud.
 */

export const SPROUT_WIDTH = 576;
export const SPROUT_HEIGHT = 252;
export const SPROUT_CENTRE = { x: SPROUT_WIDTH / 2, y: SPROUT_HEIGHT / 2 } as const;

/** Drawn radii, in the canvas's own units. */
export const ROOT_RADIUS = 24;
export const LEAF_RADIUS = 9;
export const BUD_RADIUS = 5.5;

export const LEAF_COUNT = 8;
export const BUD_COUNT = 16;
export const SPROUT_CAPACITY = LEAF_COUNT + BUD_COUNT;

export interface SproutSlot {
  kind: "leaf" | "bud";
  x: number;
  y: number;
  /** Where this slot's link starts: the centre, or the bud one ring in. */
  from: { x: number; y: number; r: number };
  /** Leaves only: the caption goes on the side away from the centre. */
  label: "above" | "below" | null;
}

const LEAF_ELLIPSE = { rx: 196, ry: 86 } as const;
const INNER_BUD_ELLIPSE = { rx: 92, ry: 50 } as const;
const OUTER_BUD_ELLIPSE = { rx: 142, ry: 76 } as const;

/**
 * Leaf angles in the order they fill, in degrees (0 = right, 90 = down):
 * alternating sides and halves, so three concepts already look balanced.
 */
const LEAF_ANGLES = [-67.5, 112.5, -157.5, 22.5, -112.5, 67.5, -22.5, 157.5] as const;
/** Bud angles, in fill order; the inner ring fills before the outer one. */
const BUD_ANGLES = [0, 180, -90, 90, -45, 135, -135, 45] as const;

/** A few px of fixed offset per slot, so the rings do not read as machined. */
const JITTER: readonly (readonly [number, number])[] = [
  [3, -2], [-4, 2], [2, 3], [-2, -3], [4, 1], [-3, -1], [1, 4], [-1, -4],
];

function onEllipse(e: { rx: number; ry: number }, degrees: number, jitter: number) {
  const a = (degrees * Math.PI) / 180;
  const [jx, jy] = JITTER[jitter % JITTER.length];
  return {
    x: SPROUT_CENTRE.x + e.rx * Math.cos(a) + jx,
    y: SPROUT_CENTRE.y + e.ry * Math.sin(a) + jy,
  };
}

function buildSlots(): SproutSlot[] {
  const root = { ...SPROUT_CENTRE, r: ROOT_RADIUS };
  const leaves = LEAF_ANGLES.map<SproutSlot>((angle, i) => {
    const p = onEllipse(LEAF_ELLIPSE, angle, i);
    return { kind: "leaf", ...p, from: root, label: angle < 0 ? "above" : "below" };
  });
  const inner = BUD_ANGLES.map<SproutSlot>((angle, i) => ({
    kind: "bud", ...onEllipse(INNER_BUD_ELLIPSE, angle, i + 3), from: root, label: null,
  }));
  const outer = BUD_ANGLES.map<SproutSlot>((angle, i) => ({
    kind: "bud",
    ...onEllipse(OUTER_BUD_ELLIPSE, angle, i + 5),
    from: { x: inner[i].x, y: inner[i].y, r: BUD_RADIUS },
    label: null,
  }));
  return [...leaves, ...inner, ...outer];
}

/** Every slot, in the order concepts fill them. */
export const SPROUT_SLOTS: readonly SproutSlot[] = buildSlots();

/**
 * The visible part of a link: from the rim of where it starts to the rim of
 * the slot's own mark.
 */
export function linkFor(slot: SproutSlot): { x1: number; y1: number; x2: number; y2: number } {
  const dx = slot.x - slot.from.x;
  const dy = slot.y - slot.from.y;
  const len = Math.hypot(dx, dy) || 1;
  const r2 = slot.kind === "leaf" ? LEAF_RADIUS : BUD_RADIUS;
  return {
    x1: slot.from.x + (dx / len) * slot.from.r,
    y1: slot.from.y + (dy / len) * slot.from.r,
    x2: slot.x - (dx / len) * r2,
    y2: slot.y - (dy / len) * r2,
  };
}

export interface SproutConcept {
  /** Stable identity: the name, case-folded. Also the mark's shape seed. */
  key: string;
  name: string;
  /** Which finished file brought it, counted from 0 in finishing order. */
  batch: number;
  /** Its place within that file's concepts, for the stagger. */
  order: number;
}

export interface SproutSource {
  /** The order the file finished in; unfinished files have none. */
  finishedSeq?: number;
  concepts?: string[];
}

/**
 * The concepts to draw, from the files that have finished: in finishing
 * order, each file's concepts in the server's order, a name counted once.
 * Appending only, so a concept keeps its slot as later files finish.
 */
export function sproutConcepts(sources: readonly SproutSource[]): SproutConcept[] {
  const finished = sources
    .filter((s): s is Required<SproutSource> => s.finishedSeq !== undefined && !!s.concepts?.length)
    .sort((a, b) => a.finishedSeq - b.finishedSeq);
  const seen = new Set<string>();
  const out: SproutConcept[] = [];
  finished.forEach((source, batch) => {
    let order = 0;
    for (const raw of source.concepts) {
      const name = raw.trim();
      const key = name.toLocaleLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      out.push({ key, name, batch, order: order++ });
    }
  });
  return out;
}
