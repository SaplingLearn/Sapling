/**
 * What Clov says in Graph Mode. Each tool's answer is one short paragraph and
 * up to three chips, built here from the model so the copy is testable and the
 * screen only renders it. Clov's Graph Mode lines are fixed copy, not a model
 * call: the live tutor is one chip away (`learn`).
 */
import { MASTERED, joinNames, minutesLabel, pct, type Concept, type GraphModel } from "./model";
import type { Route, WhatIf } from "./paths";
import { STAGES, type Stage } from "./status";

export type Action =
  | { kind: "learn"; id: string }
  | { kind: "route"; id: string }
  | { kind: "trace"; id: string }
  | { kind: "whatif"; id?: string }
  | { kind: "endWhatIf" }
  | { kind: "clear" };

export type Chip = { label: string; action: Action };
export type ClovMessage = { label: string; text: string; chips: Chip[]; focus?: string[] };

const lab = (c: Concept) => `${c.name} (${pct(c.p)}%)`;
const short = (name: string) => (name.length > 24 ? `${name.slice(0, 22).trimEnd()}…` : name);

export function welcome(m: GraphModel): ClovMessage {
  const ready = [...m.concepts.values()].filter((c) => c.ready).length;
  return {
    label: "your map",
    text: `This is everything you're learning, in one map. ${ready ? `${ready} concept${ready > 1 ? "s have" : " has"} everything ${ready > 1 ? "they need" : "it needs"}. ` : ""}Point at a concept to see what it needs and what it unlocks, or pick a lens.`,
    chips: [],
  };
}

export function conceptMessage(m: GraphModel, c: Concept, stage: Stage, hasTrace: boolean): ClovMessage {
  const needs = c.pre.map((id) => m.concepts.get(id)).filter((x): x is Concept => !!x);
  const weak = needs.filter((x) => x.p < MASTERED);
  const parts = [`${c.name} is at ${pct(c.p)}%. ${STAGES[stage].why(true)}`];
  if (c.desc) parts.push(`${c.desc} concept${c.desc > 1 ? "s build" : " builds"} on it.`);
  const chips: Chip[] = [{ label: `${c.st === "new" ? "Start" : "Review"} ${short(c.name)}`, action: { kind: "learn", id: c.id } }];
  if (c.st === "new" && weak.length) chips.push({ label: "Route here", action: { kind: "route", id: c.id } });
  else if (hasTrace) chips.push({ label: "What's under this?", action: { kind: "trace", id: c.id } });
  if (c.down && c.p < MASTERED) chips.push({ label: "What if I master this?", action: { kind: "whatif", id: c.id } });
  return { label: c.name, text: parts.join(" "), chips };
}

export function traceMessage(chain: Concept[]): ClovMessage {
  const root = chain[chain.length - 1];
  const rest = chain.slice(2).map(lab);
  return {
    label: `what is under ${chain[0].name}`,
    focus: chain.map((c) => c.id),
    text: `${lab(chain[0])} rests on ${lab(chain[1])}${rest.length ? `, which rests on ${rest.join(", which rests on ")}` : ""}. Start at the bottom: ${root.name}${root.ready ? " has everything it needs, so it is ready for you now." : " is the weakest link."} Each step up gets easier once the one under it holds.`,
    chips: [{ label: `Start ${short(root.name)}`, action: { kind: "learn", id: root.id } }, { label: "Clear the trace", action: { kind: "clear" } }],
  };
}

export function routeMessage(r: Route): ClovMessage {
  const { stops, to } = r;
  const middle = stops.slice(1, -1).map(lab);
  const skip = r.skipped.map((c) => c.name);
  const text = stops.length === 1
    ? `${to.name} already has everything it needs, so the route is one stop: about ${minutesLabel(r.total)}.`
    : `Here is the way to ${to.name}: ${stops.length} stops, about ${minutesLabel(r.total)}. Start with ${lab(stops[0])}${middle.length ? `, then ${middle.join(", then ")}` : ""}, then ${to.name} itself.${skip.length ? ` ${joinNames(skip)} ${skip.length > 1 ? "are" : "is"} already solid, so the route skips ${skip.length > 1 ? "them" : "it"}.` : ""}`;
  return {
    label: `the way to ${to.name}`,
    focus: stops.map((c) => c.id),
    text,
    chips: [{ label: `Start ${short(stops[0].name)}`, action: { kind: "learn", id: stops[0].id } }, { label: "Clear the route", action: { kind: "clear" } }],
  };
}

export function whatIfMessage(w: WhatIf, courseName: (id: string) => string): ClovMessage {
  const done: Chip = { label: "Done", action: { kind: "endWhatIf" } };
  if (!w.picked.length) {
    return { label: "what if", text: "Click any concept and I'll pretend you've mastered it. Watch what opens up further along. Click it again to take it back.", chips: [done] };
  }
  const names = (cs: Concept[]) => joinNames(cs.map((c) => c.name));
  const opens = w.opens.length
    ? `${w.opens.length} concept${w.opens.length > 1 ? "s" : ""} would open up: ${names(w.opens)}.`
    : "nothing new would open up yet, because what comes next also needs other things.";
  const moves = w.courses.map((c) => `${courseName(c.courseId)} would go from ${pct(c.from)}% to ${pct(c.to)}%`).join(", and ");
  return {
    label: "what opens up",
    focus: [...w.picked, ...w.opens].map((c) => c.id),
    text: `If you mastered ${names(w.picked)}, ${opens} ${moves}.`,
    chips: [{ label: `Start ${short(w.picked[0].name)}`, action: { kind: "learn", id: w.picked[0].id } }, done],
  };
}

export function keyMessage(stage: Stage, list: Concept[]): ClovMessage {
  const t = STAGES[stage];
  if (!list.length) return { label: `every ${t.name.toLowerCase()} icon`, text: `Nothing is ${t.name.toLowerCase()} right now.`, chips: [{ label: "Show every icon", action: { kind: "clear" } }] };
  const shown = list.slice(0, 4).map((c) => c.name);
  const chips: Chip[] = [{ label: "Show every icon", action: { kind: "clear" } }];
  if (stage !== "mastered") {
    const verb = stage === "ready" || stage === "new" ? "Start" : "Review";
    chips.unshift({ label: `${verb} ${short(list[0].name)}`, action: { kind: "learn", id: list[0].id } });
  }
  return {
    label: `every ${t.name.toLowerCase()} icon`,
    focus: list.map((c) => c.id),
    text: `${t.name}: ${list.length > 4 ? `${shown.join(", ")} and ${list.length - 4} more` : joinNames(shown)}. ${t.why(list.length === 1)}`,
    chips,
  };
}
