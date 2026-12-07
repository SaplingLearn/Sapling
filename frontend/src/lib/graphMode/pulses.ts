/**
 * The dots that travel along links while the map is at rest (build spec M25).
 * Which links carry one follows from the live statuses, by the rule the owner
 * approved for PR #995:
 *
 *  - up to 2 green: from a Growing concept to something that builds on it;
 *  - 1 blue: into a Ready concept from its most recently studied
 *    prerequisite, only when that was studied within the last 7 days;
 *  - 1 grey: from a Fading prerequisite to a concept resting on it.
 *
 * Most recently studied first; four at most.
 */
import type { MapConcept, MapModel } from "./mapModel";

export type PulseTone = "grow" | "ready" | "fade";
export type Pulse = { from: string; to: string; tone: PulseTone; /** Trips a second. */ speed: number };

const RECENT_DAYS = 7;
/** The prototype's four speeds, in the order the dots are listed. */
const SPEEDS = { grow: [0.45, 0.42], ready: 0.38, fade: 0.28 } as const;

/** Days since studied, with "never" last. */
const age = (c: MapConcept) => (c.ago == null ? Infinity : c.ago);
const byRecent = (a: MapConcept, b: MapConcept) => age(a) - age(b) || a.id.localeCompare(b.id);

export function pulsesFor(model: MapModel): Pulse[] {
  const all = [...model.concepts.values()].sort(byRecent);
  const get = (id: string) => model.concepts.get(id);
  const out: Pulse[] = [];

  const growing = all.filter((c) => c.stage === "growing" && c.post.some(get));
  growing.slice(0, 2).forEach((c, i) => {
    out.push({ from: c.id, to: c.post.find(get)!, tone: "grow", speed: SPEEDS.grow[i] });
  });

  for (const c of all) {
    if (c.stage !== "ready") continue;
    const pre = c.pre.map(get).filter((x): x is MapConcept => !!x).sort(byRecent)[0];
    if (pre && age(pre) <= RECENT_DAYS) {
      out.push({ from: pre.id, to: c.id, tone: "ready", speed: SPEEDS.ready });
      break;
    }
  }

  const fading = all.find((c) => c.stage === "fading" && c.post.some(get));
  if (fading) out.push({ from: fading.id, to: fading.post.find(get)!, tone: "fade", speed: SPEEDS.fade });
  return out;
}

/** Where a dot is along its link at time `t`, and how bright (M25). */
export function pulseAt(speed: number, index: number, t: number): { along: number; glow: number } {
  const u = (((t * speed + index * 0.27) % 1) + 1) % 1;
  return { along: u * u * (3 - 2 * u), glow: Math.sin(u * Math.PI) };
}
