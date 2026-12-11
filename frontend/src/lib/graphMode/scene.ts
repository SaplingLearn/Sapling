/**
 * How each concept is drawn for the state the map is in: how lit it is, which
 * motion it plays and what short label rides beside it. Ported from the
 * prototype's `renderVals` (`visOf`, `fx`, whispers; build spec M18, U17,
 * M24). Pure: the canvas hands in a `Scene` and draws what comes back.
 *
 * These are drawing rules, not learning rules. Which concepts are ready,
 * fading, slipping before an exam or opened by a what-if is the server's
 * answer, handed in as sets of ids.
 */
import { pct } from "./model";
import type { MapConcept } from "./mapModel";
import type { LensKey } from "./messages";
import type { Stage } from "./status";

export type Scene = {
  /** The hovered concept's neighbourhood, when hovering lights it. */
  hover: { id: string; up: ReadonlySet<string>; down: ReadonlySet<string> } | null;
  /** Concepts a hovered panel row is about. */
  rowFocus: ReadonlySet<string> | null;
  /** The key filter: only this status is lit. */
  keyStage: Stage | null;
  /** What Clov's line is about, while its panel is open. */
  talk: ReadonlySet<string>;
  /** Trace, top (stuck here) to bottom (the gap). */
  trace: readonly string[] | null;
  route: { stops: ReadonlySet<string>; from: string | null } | null;
  /** What-if: null when the tool is off. */
  whatIf: { picked: ReadonlySet<string>; opens: ReadonlySet<string>; further: ReadonlySet<string> } | null;
  /** Lasso: null when nothing is circled. */
  circled: ReadonlySet<string> | null;
  lens: LensKey | null;
  /** The one course being shown ("Show CS101"); the others fade. */
  course: string | null;
  /** Ready now: every ready concept. */
  ready: ReadonlySet<string>;
  /** By exam day: the picked exam. */
  exam: { courseId: string; covered: ReadonlySet<string>; atRisk: ReadonlySet<string> } | null;
  /** Bridges: every end, and the ends of the bridge being pointed at. */
  bridge: { ends: ReadonlySet<string>; active: ReadonlySet<string> } | null;
};

export const EMPTY_SCENE: Scene = {
  hover: null, rowFocus: null, keyStage: null, talk: new Set(), trace: null, route: null, whatIf: null,
  circled: null, lens: null, course: null, ready: new Set(), exam: null, bridge: null,
};

/** A node as the scene needs it: a course hub, or a concept. */
export type SceneNode = { id: string; hub: boolean; courseId: string; concept: MapConcept | null; stage: Stage | null };

const inHover = (s: Scene, id: string) => !!s.hover && (s.hover.id === id || s.hover.up.has(id) || s.hover.down.has(id));
const pretending = (s: Scene) => !!s.whatIf && s.whatIf.picked.size > 0;

type Rule = (s: Scene, n: SceneNode) => number | null;

/** First rule to answer wins, in the prototype's order (M18). */
const VIS_RULES: Rule[] = [
  (s, n) => (s.hover ? (inHover(s, n.id) ? 1 : n.hub ? 0.35 : 0.14) : null),
  (s, n) => (s.rowFocus && s.rowFocus.size > 1 ? (s.rowFocus.has(n.id) ? 1 : n.hub ? 0.4 : 0.2) : null),
  (s, n) => (s.keyStage ? (n.stage === s.keyStage ? 1 : n.hub ? 0.35 : 0.13) : null),
  // What Clov is talking about is never dimmed.
  (s, n) => (s.talk.has(n.id) && !s.trace && !s.circled ? 1 : null),
  (s, n) => (s.trace ? (s.trace.includes(n.id) ? 1 : n.hub ? 0.3 : 0.14) : null),
  (s, n) => (s.route ? (s.route.stops.has(n.id) || s.route.from === n.id ? 1 : n.hub ? 0.35 : 0.16) : null),
  (s, n) => {
    if (!pretending(s)) return null;
    const w = s.whatIf!;
    if (w.picked.has(n.id) || w.opens.has(n.id)) return 1;
    return n.hub ? 0.4 : w.further.has(n.id) ? 0.5 : 0.15;
  },
  (s, n) => (s.circled ? (n.hub ? 0.5 : s.circled.has(n.id) ? 1 : 0.26) : null),
  (s, n) => (s.course ? (n.courseId === s.course ? 1 : 0.16) : null),
  (s, n) => (s.rowFocus && s.rowFocus.size === 1 ? (s.rowFocus.has(n.id) || n.hub ? 1 : 0.3) : null),
  (s, n) => {
    if (s.lens !== "ready") return null;
    if (n.hub || s.ready.has(n.id)) return 1;
    return n.concept && n.concept.st === "mastered" ? 0.45 : 0.18;
  },
  (s, n) => {
    if (s.lens !== "exam" || !s.exam) return null;
    if (n.hub) return n.courseId === s.exam.courseId ? 1 : 0.4;
    return s.exam.covered.has(n.id) ? 1 : 0.2;
  },
  (s, n) => {
    if (s.lens !== "bridges" || !s.bridge) return null;
    const b = s.bridge;
    if (b.active.size) return b.active.has(n.id) ? 1 : n.hub ? 0.35 : b.ends.has(n.id) ? 0.4 : 0.12;
    return b.ends.has(n.id) ? 1 : n.hub ? 0.4 : 0.16;
  },
];

/** How lit a node is, 0..1. */
export function visOf(s: Scene, n: SceneNode): number {
  for (const rule of VIS_RULES) {
    const v = rule(s, n);
    if (v != null) return v;
  }
  return 1;
}

/** The link layer's dimming: a lens open ×.6; a key filter, trace or lasso ×.22 (M20). */
export function linkDim(s: Scene): number {
  if (s.keyStage || s.trace || s.circled) return 0.22;
  return s.lens ? 0.6 : 1;
}

export type Motion = "" | "grow" | "fade" | "ready" | "knot" | "spin" | "plateau";

/** The motion a concept's own status and signals ask for (6.2). */
export function motionOf(c: MapConcept, stage: Stage = c.stage): Motion {
  if (c.signals.some((x) => x.key === "mix_up")) return "knot";
  if (c.signals.some((x) => x.key === "stuck")) return "spin";
  if (stage === "fading") return "fade";
  if (stage === "growing") return "grow";
  if (stage === "ready") return "ready";
  if (c.signals.some((x) => x.key === "resting")) return "plateau";
  return "";
}

/**
 * The motion a concept plays now (U17): only on the hovered concept and the
 * ones Clov is talking about, never the whole map. In what-if the picked
 * concepts play Growing and what opens plays Ready.
 */
export function motionFor(s: Scene, n: SceneNode, hoveredId: string | null): Motion {
  if (!n.concept) return "";
  if (s.whatIf) return s.whatIf.picked.has(n.id) ? "grow" : s.whatIf.opens.has(n.id) ? "ready" : "";
  if (s.route || s.keyStage || !(s.talk.has(n.id) || hoveredId === n.id)) return "";
  if (s.trace) return s.trace.includes(n.id) ? motionOf(n.concept, n.stage ?? undefined) : "";
  if (s.circled) return "";
  if (s.lens === "ready") return s.ready.has(n.id) ? "ready" : "";
  if (s.lens === "exam") return "";
  return motionOf(n.concept, n.stage ?? undefined);
}

/** The colour a label takes: the status it speaks for. */
export type Tone = "grow" | "fade" | "ready" | "knot" | "spin" | "plateau";

export type Whisper = { text: string; tone: Tone };

const SIGNAL_TONE: Record<string, Tone> = { mix_up: "knot", stuck: "spin", resting: "plateau" };

/** A concept's own label when no tool or lens is speaking for it (M24). */
function ownWhisper(c: MapConcept): Whisper | null {
  for (const sig of c.signals) {
    const tone = SIGNAL_TONE[sig.key];
    if (tone && sig.label) return { text: sig.label, tone };
  }
  if (c.stage === "growing") return { text: `+${pct(c.weekDelta)} this week`, tone: "grow" };
  if (c.stage === "fading" && c.ago != null) return { text: `${c.ago} days, fading`, tone: "fade" };
  if (c.stage === "ready") return { text: "ready for you", tone: "ready" };
  return null;
}

function traceWhisper(trace: readonly string[], c: MapConcept): Whisper | null {
  const i = trace.indexOf(c.id);
  if (i < 0) return null;
  if (i === 0) return { text: `stuck here · ${pct(c.p)}%`, tone: "spin" };
  if (i === trace.length - 1) return { text: `the gap starts here · ${pct(c.p)}%`, tone: "ready" };
  return { text: `rests on this · ${pct(c.p)}%`, tone: "fade" };
}

export type WhisperFacts = {
  /** Ready now: the concepts that get a label (the first five). */
  readyTop: ReadonlySet<string>;
  /** By exam day: the slipping concepts that get a label (the first four), with their forecast. */
  examTop: ReadonlyMap<string, number>;
  /** "Dec 15". */
  examDate: string;
  /** Mastery a pretend-mastered concept counts as. */
  pretend: number;
};

/** The short label beside a concept, or null (M24). */
export function whisperFor(s: Scene, c: MapConcept, f: WhisperFacts): Whisper | null {
  if (pretending(s)) {
    const w = s.whatIf!;
    if (w.picked.has(c.id)) return { text: `if mastered · ${pct(c.p)}% → ${pct(Math.max(f.pretend, c.p))}%`, tone: "grow" };
    return w.opens.has(c.id) ? { text: "opens up", tone: "ready" } : null;
  }
  if (s.trace) return traceWhisper(s.trace, c);
  if (s.circled || s.route) return null;
  if (s.lens === "ready") {
    if (!f.readyTop.has(c.id)) return null;
    return { text: c.down ? `ready · leads to ${c.down} more` : "ready", tone: "ready" };
  }
  if (s.lens === "exam") {
    const then = f.examTop.get(c.id);
    return then == null ? null : { text: `${pct(c.p)}% → ${pct(then)}% by ${f.examDate}`, tone: "fade" };
  }
  if (s.lens === "bridges") return null;
  return ownWhisper(c);
}

/** Labels fade in from 70% zoom to 82%, and out as the view leans far (M24). */
export function whisperOpacity(zoom: number, lean: number): number {
  return (1 - lean) * Math.max(0, Math.min(1, (zoom - 0.7) / 0.12));
}

/** Below this zoom a concept carries no name (U5). At or above the opening
 *  zoom the map is readable at a glance, so names are on from the view the
 *  screen opens on rather than only once you have zoomed well in. */
export const NAME_ZOOM = 0.5;

/**
 * A concept label's opacity (U5): hidden below `NAME_ZOOM`, quieter for a
 * concept that has not got far, always on for the hovered one.
 */
export function labelOpacity(c: MapConcept, zoom: number, lean: number, near: boolean, inNeighbourhood: boolean): number {
  if (near) return 1;
  if (inNeighbourhood) return 0.95;
  if (zoom < NAME_ZOOM) return 0;
  return (c.p >= 0.45 || motionOf(c) ? 0.85 : 0.5) * (1 - lean);
}
