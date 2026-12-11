/**
 * What Clov says in Graph Mode before the tutor is asked anything: one short
 * paragraph and up to three chips per action, built here from the map so the
 * copy is testable and the panel only renders it (spec 7.5: "the first line
 * is instant"). Typing in the panel, or an Ask chip, streams the live tutor.
 *
 * How it speaks (7.5): about one concept or course, numbers not adjectives,
 * one thing to press, second person, never a quiz answer.
 */
import { joinNames, minutesLabel, pct } from "./model";
import type { MapConcept, MapModel, Route, WhatIf } from "./mapModel";
import { STAGES, type Stage } from "./status";

export type LensKey = "ready" | "exam" | "bridges";

export type Action =
  | { kind: "learn"; id: string }
  | { kind: "route"; id: string }
  | { kind: "trace"; id: string }
  | { kind: "whatif"; id?: string }
  /** Clov's line on one concept ("More on X"). */
  | { kind: "concept"; id: string }
  | { kind: "lens"; lens: LensKey }
  /** Show one course: fly to it and fade the others; again to show them all. */
  | { kind: "course"; courseId: string }
  /** Store what is pretended in what-if as the plan. */
  | { kind: "plan" }
  | { kind: "endWhatIf" }
  /** One quiz over the circled concepts. */
  | { kind: "quiz" }
  | { kind: "clear" };

export type Chip = { label: string; action: Action };

export type ClovMessage = {
  /** What it is about: "Circling <label>". */
  label: string;
  text: string;
  chips: Chip[];
  /** The concepts it rings on the map. */
  focus?: string[];
  /** The student's own words, shown above it. */
  q?: string;
  /** A bridge draws its arc instead of rings. */
  bridgeId?: string;
};

const lab = (c: MapConcept) => `${c.name} (${pct(c.p)}%)`;
const short = (name: string) => (name.length > 24 ? `${name.slice(0, 22).trimEnd()}…` : name);
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
const verb = (c: MapConcept) => (c.st === "new" ? "Start" : "Review");

export function welcome(readyCount: number): ClovMessage {
  const ready = readyCount
    ? `${readyCount} ${plural(readyCount, "concept has", "concepts have")} everything ${plural(readyCount, "it needs", "they need")}. `
    : "";
  return {
    label: "your map",
    text: `This is everything you're learning, in one map. ${ready}Point at a concept to see what it needs and what it unlocks, or pick a lens.`,
    chips: [],
  };
}

/** The chips a concept offers: study it, then whichever map tools answer for it. */
function conceptChips(c: MapConcept): Chip[] {
  const chips: Chip[] = [{ label: `${verb(c)} ${short(c.name)}`, action: { kind: "learn", id: c.id } }];
  if (c.st === "new" && c.tools.includes("route") && c.pre.length) chips.push({ label: "Route here", action: { kind: "route", id: c.id } });
  else if (c.tools.includes("trace")) chips.push({ label: "What's under this?", action: { kind: "trace", id: c.id } });
  if (c.down && c.tools.includes("what_if")) chips.push({ label: "What if I master this?", action: { kind: "whatif", id: c.id } });
  return chips;
}

export function conceptMessage(c: MapConcept, stage: Stage = c.stage): ClovMessage {
  const parts = [`${c.name} is at ${pct(c.p)}%. ${(stage === c.stage && c.reason) || STAGES[stage].why(true)}`];
  for (const s of c.signals) parts.push(s.says);
  if (c.desc) parts.push(`${c.desc} ${plural(c.desc, "concept builds", "concepts build")} on it.`);
  return { label: c.name, text: parts.join(" "), chips: conceptChips(c), focus: [c.id] };
}

export function courseMessage(code: string, concepts: MapConcept[], courseId: string): ClovMessage {
  if (!concepts.length) return { label: code, text: `${code} has no concepts on your map yet.`, chips: [] };
  const mean = concepts.reduce((s, c) => s + c.p, 0) / concepts.length;
  const weakest = [...concepts].sort((a, b) => a.p - b.p)[0];
  return {
    label: code,
    text: `${code}: ${concepts.length} ${plural(concepts.length, "concept")}, ${pct(mean)}% on average. ${weakest.name} is the weakest at ${pct(weakest.p)}%.`,
    chips: [
      { label: `Show ${code}`, action: { kind: "course", courseId } },
      { label: `More on ${short(weakest.name)}`, action: { kind: "concept", id: weakest.id } },
    ],
  };
}

export function traceMessage(chain: MapConcept[]): ClovMessage {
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
  const names = (cs: MapConcept[]) => joinNames(cs.map((c) => c.name));
  const opens = w.opens.length
    ? `${w.opens.length} ${plural(w.opens.length, "concept")} would open up: ${names(w.opens)}.`
    : "nothing new would open up yet, because what comes next also needs other things.";
  const moves = w.courses.map((c) => `${courseName(c.courseId)} would go from ${pct(c.from)}% to ${pct(c.to)}%`).join(", and ");
  return {
    label: "what opens up",
    focus: [...w.picked, ...w.opens].map((c) => c.id),
    text: `If you mastered ${names(w.picked)}, ${opens}${moves ? ` ${moves}.` : ""}`,
    chips: [{ label: "Plan these", action: { kind: "plan" } }, done],
  };
}

/** A finished loop (the prototype's `finishLasso`): what was circled, and why
 *  a mixed quiz. Its chips are the bar's own two buttons. */
export function lassoMessage(circled: MapConcept[], courseName: (id: string) => string): ClovMessage {
  const courses = [...new Set(circled.map((c) => c.courseId))].map(courseName).join(" and ");
  return {
    label: `${circled.length} circled concepts`,
    focus: circled.map((c) => c.id),
    text: `You circled ${circled.length} ${plural(circled.length, "concept")} from ${courses}. A mixed quiz shuffles them, so each question makes you work out which idea it needs before you answer. It feels harder than one topic at a time, and that effort is the point.`,
    chips: [{ label: "Quiz these together", action: { kind: "quiz" } }, { label: "Clear the circle", action: { kind: "clear" } }],
  };
}

export function keyMessage(stage: Stage, list: MapConcept[]): ClovMessage {
  const t = STAGES[stage];
  if (!list.length) return { label: `every ${t.name.toLowerCase()} icon`, text: `Nothing is ${t.name.toLowerCase()} right now.`, chips: [{ label: "Show every icon", action: { kind: "clear" } }] };
  const shown = list.slice(0, 4).map((c) => c.name);
  const chips: Chip[] = [{ label: "Show every icon", action: { kind: "clear" } }];
  if (stage !== "mastered") chips.unshift({ label: `${verb(list[0])} ${short(list[0].name)}`, action: { kind: "learn", id: list[0].id } });
  return {
    label: `every ${t.name.toLowerCase()} icon`,
    focus: list.slice(0, 14).map((c) => c.id),
    text: `${t.name}: ${list.length > 4 ? `${shown.join(", ")} and ${list.length - 4} more` : joinNames(shown)}. ${t.why(list.length === 1)}`,
    chips,
  };
}

/* ── Lenses (7.2): one line on what the lens found ─────────────────────── */

export function readyLensMessage(ready: MapConcept[], courseName: (id: string) => string): ClovMessage {
  const top = ready[0];
  if (!top) return { label: "what is ready now", text: "Nothing is ready right now: everything you could start needs something underneath first.", chips: [] };
  const leads = top.down
    ? ` ${top.name} leads to the most: ${top.down} later ${courseName(top.courseId)} ${plural(top.down, "concept waits", "concepts wait")} on it.`
    : "";
  return {
    label: "what is ready now",
    focus: ready.slice(0, 3).map((c) => c.id),
    text: `${ready.length} ${plural(ready.length, "concept")} across your courses ${plural(ready.length, "has", "have")} everything ${plural(ready.length, "it needs", "they need")} under ${plural(ready.length, "it", "them")}.${leads}`,
    chips: [{ label: `${verb(top)} ${short(top.name)}`, action: { kind: "learn", id: top.id } }],
  };
}

export type ExamLensFacts = {
  /** "CS 131 Midterm". */
  name: string;
  /** "Dec 15". */
  date: string;
  /** How many concepts the exam covers. */
  covered: number;
  /** The concepts that slip before it, the largest drop first. */
  slipping: { concept: MapConcept; then: number }[];
};

export function examLensMessage(x: ExamLensFacts): ClovMessage {
  const worst = x.slipping[0];
  if (!worst) return { label: x.name, text: `Nothing on your ${x.name} slips far by ${x.date}. You can leave it until then.`, chips: [] };
  const n = x.slipping.length;
  return {
    label: `what slips by ${x.date}`,
    focus: x.slipping.slice(0, 4).map((r) => r.concept.id),
    text: `By ${x.date}, ${n} of the ${x.covered} ${plural(x.covered, "concept")} on your ${x.name} will have slipped if you leave ${plural(n, "it", "them")}. ${worst.concept.name} drops the most, from ${pct(worst.concept.p)}% to ${pct(worst.then)}%. A short review of each this week holds them where they are.`,
    chips: [{ label: `Review ${short(worst.concept.name)}`, action: { kind: "learn", id: worst.concept.id } }],
  };
}

export type BridgeFacts = { id: string; learn: MapConcept; known: MapConcept; why: string | null };

export function bridgeMessage(b: BridgeFacts, courseName: (id: string) => string): ClovMessage {
  const { learn, known } = b;
  return {
    label: `the bridge to ${learn.name}`,
    bridgeId: b.id,
    focus: [known.id, learn.id],
    q: `How does ${known.name} help with ${learn.name}?`,
    text: `${known.name} (${courseName(known.courseId)}, ${pct(known.p)}%) and ${learn.name} (${courseName(learn.courseId)}, ${pct(learn.p)}%) are the same idea.${b.why ? ` ${b.why}` : ""} Starting from what you know makes ${learn.name} quicker to learn.`,
    chips: [{ label: `Learn ${short(learn.name)}`, action: { kind: "learn", id: learn.id } }],
  };
}

export function bridgesLensMessage(bridges: BridgeFacts[], courseName: (id: string) => string): ClovMessage {
  const top = bridges[0];
  if (!top) return { label: "ideas that carry across", text: "No idea in one of your courses has turned up in another yet. Bridges appear as your courses add material.", chips: [] };
  return {
    label: "ideas that carry across",
    bridgeId: top.id,
    focus: [top.known.id, top.learn.id],
    text: `${bridges.length} ${plural(bridges.length, "idea")} you already have in one course ${plural(bridges.length, "shows", "show")} up again in another. The biggest lift: ${top.known.name} (${pct(top.known.p)}% in ${courseName(top.known.courseId)}) is the same thing as ${top.learn.name} (${pct(top.learn.p)}% in ${courseName(top.learn.courseId)}).`,
    chips: [{ label: `Learn ${short(top.learn.name)}`, action: { kind: "learn", id: top.learn.id } }],
  };
}

/* ── A click on empty map (M35): Clov reads that spot ───────────────────── */

/** Which of the concepts at a spot to watch: struggling, then fading, then the weakest. */
function toWatch(hits: MapConcept[]): MapConcept {
  const rank = (c: MapConcept) => (c.stage === "review" ? 2 : c.stage === "fading" ? 1 : 0);
  return [...hits].sort((a, b) => rank(b) - rank(a) || a.p - b.p)[0];
}

function watchLine(c: MapConcept): string {
  if (c.stage === "review") return `${c.name} is the one to look at: it is struggling at ${pct(c.p)}%, so I would start there.`;
  if (c.stage === "fading" && c.ago != null) return `${c.name} is fading, last studied ${c.ago} ${plural(c.ago, "day")} ago, so a short review there helps the whole patch.`;
  return `${c.name} is the weakest here at ${pct(c.p)}%, so I would start there.`;
}

/** `hits`: the concepts round the click, nearest first (2 to 6 of them). */
export function spotMessage(hits: MapConcept[], courseName: (id: string) => string): ClovMessage {
  const courses = [...new Set(hits.map((c) => c.courseId))].map(courseName);
  const one = courses.length === 1;
  const mean = hits.reduce((s, c) => s + c.p, 0) / hits.length;
  const watch = toWatch(hits);
  const names = hits.slice(0, 3).map((c) => c.name);
  const more = hits.length - 3;
  const list = more > 0
    ? `${names.slice(0, -1).join(", ")}, ${names[names.length - 1]} and ${more} more`
    : joinNames(names);
  const where = one ? `part of ${courses[0]}` : `where ${joinNames(courses)} meet`;
  return {
    label: `${hits.length} concepts${one ? ` in ${courses[0]}` : ""}`,
    focus: hits.map((c) => c.id),
    q: "What's going on here?",
    text: `You pointed at ${where}: ${list}. Together they average ${pct(mean)}%. ${watchLine(watch)}`,
    chips: [
      { label: `${verb(watch)} ${short(watch.name)}`, action: { kind: "learn", id: watch.id } },
      { label: `More on ${short(watch.name)}`, action: { kind: "concept", id: watch.id } },
    ],
  };
}

/* ── The note queue (M34, 7.5) ─────────────────────────────────────────── */

const QUEUE_MAX = 6;

/**
 * What Clov cycles through when left alone: fading reviews first, then
 * mix-ups, then ready concepts; within each, a course with an exam inside 14
 * days moves up. `examSoon` holds those courses' ids.
 */
export function noteQueue(model: MapModel, examSoon: ReadonlySet<string>): ClovMessage[] {
  const all = [...model.concepts.values()];
  const soonFirst = (a: MapConcept, b: MapConcept) => Number(examSoon.has(b.courseId)) - Number(examSoon.has(a.courseId));
  const fading = all.filter((c) => c.stage === "fading").sort((a, b) => soonFirst(a, b) || (b.ago ?? 0) - (a.ago ?? 0));
  const mixUps = all.filter((c) => c.stage !== "fading" && c.signals.some((s) => s.key === "mix_up")).sort(soonFirst);
  const ready = all.filter((c) => c.stage === "ready").sort((a, b) => soonFirst(a, b) || b.down - a.down || b.p - a.p);
  const seen = new Set<string>();
  const out: ClovMessage[] = [];
  for (const c of [...fading, ...mixUps, ...ready]) {
    if (seen.has(c.id) || out.length >= QUEUE_MAX) continue;
    seen.add(c.id);
    out.push(conceptMessage(c));
  }
  return out;
}

/** The first sentence, then the rest: Clov's line is shown as two bubbles (M33). */
export function splitBubbles(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["”']?\s*|[^.!?]+$/g) ?? [text];
  return parts.length > 1 ? [parts[0], parts.slice(1).join("")] : [text];
}

/** "Dec 15". */
export function examDateLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
