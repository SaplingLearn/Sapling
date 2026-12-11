import { describe, expect, it } from "vitest";
import type { GraphNode } from "@/lib/data";
import { bridgeArc, chainPath, hoverPaths, linkOpacity, linkPaths, linkWidths, whatIfPath, type Link } from "./lines";
import { looksFor, whisperOffset, type LookCtx } from "./look";
import { conceptsFor, mapModel, reach, resolveRoute, resolveWhatIf } from "./mapModel";
import { conceptMessage, courseMessage, keyMessage, lassoMessage, noteQueue, splitBubbles, spotMessage, welcome, whatIfMessage } from "./messages";
import { pulseAt, pulsesFor } from "./pulses";
import { EMPTY_SCENE, labelOpacity, linkDim, motionFor, visOf, whisperFor, whisperOpacity, type Scene, type SceneNode, type WhisperFacts } from "./scene";

type Extra = Record<string, unknown>;
const concept = (id: string, courseId: string, p: number, extra: Extra = {}): GraphNode => ({
  id, name: `Name ${id}`, subject: courseId, color: "#60842c", course_id: courseId,
  mastery_score: p, mastery_tier: p >= 0.8 ? "mastered" : p >= 0.3 ? "learning" : p > 0 ? "struggling" : "unexplored",
  stage: "new", stage_reason: "", needs: [], unlocks: [], ready: false, signals: [], slip: null, further: 0, further_open: 0, ago: null, tools: [],
  ...extra,
} as GraphNode);
const hub = (id: string, courseId: string): GraphNode => ({ id, name: courseId, subject: courseId, color: "#3e6f8a", course_id: courseId, is_subject_root: true, mastery_score: 0, mastery_tier: "unexplored" });

// a → b → c in one course; d (ready) alone in another.
const NODES = [
  hub("r1", "c1"),
  hub("r2", "c2"),
  concept("a", "c1", 0.9, { stage: "growing", unlocks: ["b"], further: 2, further_open: 2, ago: 1, week_delta: 0.12 }),
  concept("b", "c1", 0.5, { stage: "fading", needs: ["a"], unlocks: ["c"], further: 1, further_open: 1, ago: 12, tools: ["what_if"], signals: [{ key: "stuck", label: "12 tries, no streak", says: "x" }] }),
  concept("c", "c1", 0, { stage: "ready", needs: ["b"], ready: true, tools: ["route"] }),
  concept("d", "c2", 0, { stage: "ready", ready: true }),
];
const MODEL = mapModel(NODES);
const POS = new Map([["r1", { x: 500, y: 450 }], ["r2", { x: 900, y: 450 }], ["a", { x: 400, y: 400 }], ["b", { x: 450, y: 300 }], ["c", { x: 520, y: 220 }], ["d", { x: 950, y: 380 }]]);
const LINKS: Link[] = [
  { source: "a", target: "b", anchor: false },
  { source: "b", target: "c", anchor: false },
  { source: "r1", target: "a", anchor: true },
  { source: "r2", target: "d", anchor: true },
];
const sceneNode = (id: string): SceneNode => {
  const c = MODEL.concepts.get(id) ?? null;
  return { id, hub: !c, courseId: NODES.find((n) => n.id === id)!.course_id, concept: c, stage: c?.stage ?? null };
};
const scene = (over: Partial<Scene>): Scene => ({ ...EMPTY_SCENE, ...over });
const FACTS: WhisperFacts = { readyTop: new Set(["c"]), examTop: new Map([["b", 0.3]]), examDate: "Dec 15", pretend: 0.8 };

describe("mapModel", () => {
  it("indexes the server's fields and derives nothing", () => {
    const b = MODEL.concepts.get("b")!;
    expect([b.stage, b.pre, b.post, b.desc, b.down, b.ago, b.tools]).toEqual(["fading", ["a"], ["c"], 1, 1, 12, ["what_if"]]);
    expect(MODEL.courses.get("c2")?.rootId).toBe("r2");
    expect(MODEL.concepts.has("r1")).toBe(false);
  });
  it("gives a node without the server's fields blanks, not a status of its own making", () => {
    const bare = mapModel([{ id: "x", name: "X", subject: "s", color: "#000000", course_id: "c", mastery_score: 0.5, mastery_tier: "learning" }]).concepts.get("x")!;
    expect([bare.stage, bare.pre, bare.tools, bare.ready, bare.reason]).toEqual(["progress", [], [], false, ""]);
  });
  it("turns the tools' ids back into concepts, dropping what the map no longer holds", () => {
    expect(conceptsFor(MODEL, ["c", "gone", "a"]).map((c) => c.id)).toEqual(["c", "a"]);
    expect(reach(MODEL, "a", "post").map((c) => c.id).sort()).toEqual(["b", "c"]);
    const route = resolveRoute(MODEL, "c", { stops: [{ id: "b", minutes: 15 }, { id: "gone", minutes: 5 }, { id: "c", minutes: 25 }], total_minutes: 45, from_id: "a", skipped_ids: [] })!;
    expect([route.stops.map((c) => c.id), route.minutes, route.total, route.from?.id]).toEqual([["b", "c"], [15, 25], 45, "a"]);
    expect(resolveRoute(MODEL, "c", { stops: [], total_minutes: 0, from_id: null, skipped_ids: [] })).toBeNull();
    expect(resolveWhatIf(MODEL, ["b"], { opens: ["c"], course_avgs: [{ course_id: "c1", before: 0.4, after: 0.5 }] }).courses).toEqual([{ courseId: "c1", from: 0.4, to: 0.5 }]);
  });
});

describe("visOf (M18)", () => {
  const vis = (s: Scene, id: string) => visOf(s, sceneNode(id));
  it("lights everything at rest", () => {
    expect(["a", "r1"].map((id) => vis(EMPTY_SCENE, id))).toEqual([1, 1]);
  });
  it("lights a hovered neighbourhood over any lens", () => {
    const s = scene({ lens: "ready", ready: new Set(["c"]), hover: { id: "b", up: new Set(["a"]), down: new Set(["c"]) } });
    expect(["a", "b", "c", "d", "r1"].map((id) => vis(s, id))).toEqual([1, 1, 1, 0.14, 0.35]);
  });
  it("Ready now: ready 1, mastered .45, the rest .18, hubs lit", () => {
    const s = scene({ lens: "ready", ready: new Set(["c", "d"]) });
    expect(["c", "a", "b", "r1"].map((id) => vis(s, id))).toEqual([1, 0.45, 0.18, 1]);
  });
  it("By exam day: on the exam 1, the rest .2, the other course's hub .4", () => {
    const s = scene({ lens: "exam", exam: { courseId: "c1", covered: new Set(["a", "b"]), atRisk: new Set(["b"]) } });
    expect(["a", "d", "r1", "r2"].map((id) => vis(s, id))).toEqual([1, 0.2, 1, 0.4]);
  });
  it("Bridges: both ends 1; with one pointed at, the other ends .4 and the rest .12", () => {
    const ends = new Set(["a", "d", "b"]);
    expect(["a", "c"].map((id) => vis(scene({ lens: "bridges", bridge: { ends, active: new Set() } }), id))).toEqual([1, 0.16]);
    expect(["a", "b", "c"].map((id) => vis(scene({ lens: "bridges", bridge: { ends, active: new Set(["a", "d"]) } }), id))).toEqual([1, 0.4, 0.12]);
  });
  it("trace, route, what-if, lasso and the key filter each have their own levels", () => {
    expect(["a", "d", "r1"].map((id) => vis(scene({ trace: ["b", "a"] }), id))).toEqual([1, 0.14, 0.3]);
    expect(["a", "b", "d", "r1"].map((id) => vis(scene({ route: { stops: new Set(["b"]), from: "a" } }), id))).toEqual([1, 1, 0.16, 0.35]);
    const pretend = scene({ whatIf: { picked: new Set(["a"]), opens: new Set(["b"]), further: new Set(["b", "c"]) } });
    expect(["a", "b", "c", "d", "r1"].map((id) => vis(pretend, id))).toEqual([1, 1, 0.5, 0.15, 0.4]);
    expect(["a", "b", "r1"].map((id) => vis(scene({ circled: new Set(["a"]) }), id))).toEqual([1, 0.26, 0.5]);
    expect(["b", "a", "r1"].map((id) => vis(scene({ keyStage: "fading" }), id))).toEqual([1, 0.13, 0.35]);
  });
  it("one course shown: its concepts and hub 1, every other course .16, under a lasso or a tool", () => {
    const s = scene({ course: "c1" });
    expect(["a", "r1", "d", "r2"].map((id) => vis(s, id))).toEqual([1, 1, 0.16, 0.16]);
    // A lasso still wins, as in the prototype's order.
    expect(vis(scene({ course: "c1", circled: new Set(["d"]) }), "d")).toBe(1);
  });
  it("never dims what Clov is talking about, and What if with nothing picked dims nothing", () => {
    expect(vis(scene({ lens: "ready", ready: new Set(), talk: new Set(["b"]) }), "b")).toBe(1);
    expect(vis(scene({ whatIf: { picked: new Set(), opens: new Set(), further: new Set() } }), "d")).toBe(1);
  });
  it("dims the links by what is open (M20)", () => {
    expect([linkDim(EMPTY_SCENE), linkDim(scene({ lens: "exam" })), linkDim(scene({ trace: ["a"] })), linkDim(scene({ keyStage: "ready" }))]).toEqual([1, 0.6, 0.22, 0.22]);
  });
});

describe("motion and labels (U17, M24)", () => {
  it("plays a signal only on the hovered concept and what Clov is talking about", () => {
    expect(motionFor(EMPTY_SCENE, sceneNode("b"), null)).toBe("");
    expect(motionFor(EMPTY_SCENE, sceneNode("b"), "b")).toBe("spin");
    expect(motionFor(scene({ talk: new Set(["a"]) }), sceneNode("a"), null)).toBe("grow");
    expect(motionFor(EMPTY_SCENE, sceneNode("r1"), "r1")).toBe("");
  });
  it("in what-if the picked play Growing and what opens plays Ready", () => {
    const s = scene({ whatIf: { picked: new Set(["b"]), opens: new Set(["c"]), further: new Set() } });
    expect(["b", "c", "a"].map((id) => motionFor(s, sceneNode(id), "a"))).toEqual(["grow", "ready", ""]);
  });
  it("labels each mode's concepts in the app's words", () => {
    const w = (s: Scene, id: string) => whisperFor(s, MODEL.concepts.get(id)!, FACTS)?.text ?? null;
    expect([w(EMPTY_SCENE, "a"), w(EMPTY_SCENE, "b"), w(EMPTY_SCENE, "c")]).toEqual(["+12 this week", "12 tries, no streak", "ready for you"]);
    expect([w(scene({ lens: "ready" }), "c"), w(scene({ lens: "ready" }), "d")]).toEqual(["ready", null]);
    expect(w(scene({ lens: "exam" }), "b")).toBe("50% → 30% by Dec 15");
    expect(["c", "b", "a"].map((id) => w(scene({ trace: ["c", "b", "a"] }), id))).toEqual(["stuck here · 0%", "rests on this · 50%", "the gap starts here · 90%"]);
    const pretend = scene({ whatIf: { picked: new Set(["b"]), opens: new Set(["c"]), further: new Set() } });
    expect([w(pretend, "b"), w(pretend, "c"), w(pretend, "a")]).toEqual(["if mastered · 50% → 80%", "opens up", null]);
    expect(w(scene({ lens: "bridges" }), "a")).toBeNull();
  });
  it("fades labels in from 70% to 82% zoom, and concept names in at the opening zoom", () => {
    expect([whisperOpacity(0.7, 0), whisperOpacity(0.76, 0), whisperOpacity(0.9, 0), whisperOpacity(0.9, 1)]).toEqual([0, expect.closeTo(0.5, 5), 1, 0]);
    const b = MODEL.concepts.get("b")!;
    // Under 45% with no signal of its own: its name stays quiet.
    const quiet = mapModel([concept("q", "c1", 0.2, { stage: "new" })]).concepts.get("q")!;
    // Names are on from the view the screen opens on (55%), off only further out.
    expect([labelOpacity(b, 0.4, 0, false, false), labelOpacity(b, 0.55, 0, false, false), labelOpacity(b, 0.9, 0, false, false), labelOpacity(b, 0.55, 0, true, false), labelOpacity(quiet, 0.9, 0, false, false)]).toEqual([0, 0.85, 0.85, 1, 0.5]);
  });
});

describe("looksFor (U5, U6, M22, M23)", () => {
  const ctx = (over: Partial<LookCtx> = {}): LookCtx => ({
    s: 0.55, lean: 0, mastery: false, scene: EMPTY_SCENE, hoverId: null, near: new Set(), stages: new Map(), showTiles: true,
    belief: (c) => c.p, badges: new Map(), courseName: (id) => id.toUpperCase(), concepts: MODEL.concepts, ...over,
  });
  const look = (id: string, over: Partial<LookCtx> = {}) => looksFor(NODES, POS, ctx(over)).find((l) => l.id === id)!;
  it("gives a tile only to the statuses that ask for something", () => {
    expect(["a", "b", "c"].map((id) => look(id).tile?.stage ?? null)).toEqual(["growing", "fading", "ready"]);
    expect(look("b", { showTiles: false }).tile).toBeNull();
    expect(look("r1").tile).toBeNull();
  });
  it("keeps a tile the same size on screen and grows the hovered one's", () => {
    expect(look("b").tile!.k).toBeCloseTo(1 / 0.55, 5);
    expect([look("b").tile!.hovered, look("b", { near: new Set(["b"]) }).tile!.hovered]).toEqual([false, true]);
  });
  it("shrinks an exam concept to its forecast, with a ghost ring at today's size", () => {
    const exam = { scene: scene({ lens: "exam", exam: { courseId: "c1", covered: new Set(["b"]), atRisk: new Set(["b"]) } }), belief: () => 0.3 };
    const then = look("b", exam);
    expect(then.r).toBeLessThan(look("b").r);
    expect(then.ghost).toBeCloseTo(2 * look("b").r + 6, 5);
    expect(then.filter).toBe("grayscale(0.85)");
    expect(look("b").ghost).toBeNull();
  });
  it("rings what is circled or pretend-mastered, and drops its tile", () => {
    expect(look("b", { scene: scene({ circled: new Set(["b"]) }) }).selected).toBe(true);
    const pretend = look("b", { scene: scene({ whatIf: { picked: new Set(["b"]), opens: new Set(), further: new Set() } }) });
    expect([pretend.selected, pretend.tile, pretend.motion]).toEqual([true, null, "grow"]);
  });
  it("colours by course or by mastery, hubs keeping their course colour", () => {
    expect(look("a", { mastery: true }).fill).toBe("#A3B06D");
    expect([look("r1", { mastery: true }).fill, look("r1").fill]).toEqual(["#3e6f8a", "#3e6f8a"]);
    expect(look("a", { mastery: true }).fillOpacity).toBe(1);
  });
  it("badges a hub for the open lens, but not under a trace or a lasso", () => {
    const badges = new Map([["c1", { text: "1 ready now", tone: "ready" as const }]]);
    expect(look("r1", { badges }).badge?.text).toBe("1 ready now");
    expect(look("r1", { badges, scene: scene({ trace: ["a"] }) }).badge).toBeNull();
    expect(look("r1").label).toBe("C1");
  });
  it("places a label clear of the tile", () => {
    expect(whisperOffset(10, 1, 0)).toEqual({ x: expect.closeTo(29.2, 1), y: -22 });
  });
});

describe("lines (M19, M20, M26–M29)", () => {
  it("draws one path per course and kind", () => {
    const paths = linkPaths(LINKS, POS, (id) => NODES.find((n) => n.id === id)!.course_id);
    expect(paths.map((p) => [p.courseId, p.anchor])).toEqual([["c1", false], ["c1", true], ["c2", true]]);
    expect(paths[0].d).toBe("M400.0,400.0L450.0,300.0M450.0,300.0L520.0,220.0");
  });
  it("thins links at the opening zoom and dims them in Mastery mode", () => {
    expect(linkWidths(1.7, 0)).toEqual({ anchor: expect.closeTo(1.8, 5), edge: expect.closeTo(4.16, 5) });
    expect(linkWidths(0.55, 0).edge).toBeCloseTo(2.08, 5);
    expect(linkWidths(0.32, 1).anchor).toBeCloseTo((0.9 / 0.32) * 0.5, 5);
    expect([linkOpacity(false, 0, 1), linkOpacity(true, 0, 0.6)]).toEqual([{ anchor: 0.22, edge: 0.32 }, { anchor: expect.closeTo(0.084, 5), edge: expect.closeTo(0.12, 5) }]);
  });
  it("colours the hovered concept's way down and its way up", () => {
    expect(hoverPaths(LINKS, POS, { id: "b", up: new Set(["a"]), down: new Set(["c"]) })).toEqual({ up: "M400.0,400.0L450.0,300.0", down: "M450.0,300.0L520.0,220.0" });
  });
  it("runs a route, a trace and a what-if along the map", () => {
    expect(chainPath(["a", "gone", "c"], POS)).toBe("M400.0,400.0L520.0,220.0");
    expect(whatIfPath(LINKS, POS, new Set(["b"]))).toBe("M450.0,300.0L520.0,220.0");
  });
  it("bows a bridge away from the map's centre and stops short of both concepts", () => {
    const arc = bridgeArc({ x: 500, y: 300 }, { x: 900, y: 300 }, 10, 12, 1);
    // The midpoint is above the centre (720, 450), so the control point goes further up.
    expect(arc.d).toMatch(/^M[\d.]+,[\d.]+Q700\.0,220\.0 /);
    expect(arc.mid).toEqual({ x: 700, y: 260 });
    const [, sx] = arc.d.match(/^M([\d.]+)/)!;
    expect(Number(sx)).toBeGreaterThan(510);
    expect(arc.head).toMatch(/Z$/);
  });
});

describe("pulses (M25)", () => {
  it("sends green from Growing, blue into Ready from a fresh prerequisite, grey from Fading", () => {
    const m = mapModel([
      concept("g", "c", 0.7, { stage: "growing", unlocks: ["x"], ago: 0 }),
      concept("x", "c", 0.2, { stage: "review", needs: ["g"] }),
      concept("m", "c", 0.9, { stage: "mastered", unlocks: ["r"], ago: 3 }),
      concept("r", "c", 0, { stage: "ready", needs: ["m"] }),
      concept("f", "c", 0.6, { stage: "fading", unlocks: ["y"], ago: 20 }),
      concept("y", "c", 0.1, { stage: "review", needs: ["f"] }),
    ]);
    expect(pulsesFor(m).map((p) => [p.from, p.to, p.tone])).toEqual([["g", "x", "grow"], ["m", "r", "ready"], ["f", "y", "fade"]]);
  });
  it("sends no blue when the prerequisite was studied more than a week ago, and four at most", () => {
    const stale = mapModel([concept("m", "c", 0.9, { stage: "mastered", unlocks: ["r"], ago: 9 }), concept("r", "c", 0, { stage: "ready", needs: ["m"] })]);
    expect(pulsesFor(stale)).toEqual([]);
    const many = mapModel(["1", "2", "3"].flatMap((i) => [concept(`g${i}`, "c", 0.7, { stage: "growing", unlocks: [`x${i}`], ago: Number(i) }), concept(`x${i}`, "c", 0.2, { needs: [`g${i}`] })]));
    expect(pulsesFor(many).map((p) => p.from)).toEqual(["g1", "g2"]);
  });
  it("eases a dot along its link and fades it at both ends", () => {
    expect(pulseAt(0.5, 0, 0)).toEqual({ along: 0, glow: 0 });
    expect(pulseAt(0.5, 0, 1)).toEqual({ along: 0.5, glow: 1 });
  });
});

describe("Clov's lines", () => {
  it("a course's line offers to show that course", () => {
    const m = courseMessage("CS101", [...MODEL.concepts.values()].filter((c) => c.courseId === "c1"), "c1");
    expect(m.chips[0]).toEqual({ label: "Show CS101", action: { kind: "course", courseId: "c1" } });
    expect(courseMessage("CS101", [], "c1").chips).toEqual([]);
  });
  const name = (id: string) => (id === "c1" ? "CS 111" : "MA 293");
  it("says a concept's status in the server's sentence, with the tools that answer for it", () => {
    const b = { ...MODEL.concepts.get("b")!, reason: "Not studied in 12 days." };
    const m = conceptMessage(b);
    expect(m.text).toMatch(/^Name b is at 50%\. Not studied in 12 days\./);
    expect(m.chips.map((c) => c.action.kind)).toEqual(["learn", "whatif"]);
    expect(m.focus).toEqual(["b"]);
  });
  it("splits a line into its first sentence and the rest (M33)", () => {
    expect(splitBubbles("One. Two. Three.")).toEqual(["One. ", "Two. Three."]);
    expect(splitBubbles("Just one")).toEqual(["Just one"]);
  });
  it("offers Plan these only once something is pretended", () => {
    expect(whatIfMessage(resolveWhatIf(MODEL, [], null), name).chips.map((c) => c.label)).toEqual(["Done"]);
    const w = whatIfMessage(resolveWhatIf(MODEL, ["b"], { opens: ["c"], course_avgs: [{ course_id: "c1", before: 0.47, after: 0.57 }] }), name);
    expect(w.chips.map((c) => c.label)).toEqual(["Plan these", "Done"]);
    expect(w.text).toMatch(/1 concept would open up: Name c\. CS 111 would go from 47% to 57%\./);
  });
  it("says what a loop circled, with the bar's two buttons as its chips", () => {
    const circled = ["a", "b", "d"].map((id) => MODEL.concepts.get(id)!);
    const m = lassoMessage(circled, name);
    const courses = [...new Set(circled.map((c) => name(c.courseId)))].join(" and ");
    expect(m.label).toBe("3 circled concepts");
    expect(m.focus).toEqual(["a", "b", "d"]);
    expect(m.text).toBe(`You circled 3 concepts from ${courses}. A mixed quiz shuffles them, so each question makes you work out which idea it needs before you answer. It feels harder than one topic at a time, and that effort is the point.`);
    expect(m.chips).toEqual([{ label: "Quiz these together", action: { kind: "quiz" } }, { label: "Clear the circle", action: { kind: "clear" } }]);
  });
  it("reads a spot, a status and the welcome without calling the tutor", () => {
    expect(spotMessage([MODEL.concepts.get("b")!, MODEL.concepts.get("a")!], name).focus).toEqual(["b", "a"]);
    expect(keyMessage("fading", [MODEL.concepts.get("b")!]).text).toMatch(/Name b/);
    expect(welcome(2).text).toMatch(/2 concepts have everything they need/);
  });
  it("queues its notes: fading first, then mix-ups, then ready, six at most", () => {
    const queue = noteQueue(MODEL, new Set());
    expect(queue.length).toBeLessThanOrEqual(6);
    expect(queue[0].focus).toEqual(["b"]);
  });
});
