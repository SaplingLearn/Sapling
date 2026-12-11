"use client";

/**
 * Graph Mode's state: which lens is open, what Clov is saying, the one tool
 * drawn on the map, what is circled or hovered, and how the panels are
 * folded. Everything a lens or a tool FOUND is the server's answer (the map
 * payload and the tool routes); this hook only holds what the student chose
 * and turns it into the `Scene` the canvas draws.
 */
import React from "react";
import { courseLabel } from "@/lib/graph/nodeStyle";
import { useGraphColorMode } from "@/lib/graph/colorMode";
import { addToPlan, reportEvent } from "@/lib/graphMode/api";
import { conceptsFor, mapModel, reach, type MapConcept } from "@/lib/graphMode/mapModel";
import {
  bridgeMessage, bridgesLensMessage, conceptMessage, courseMessage, examDateLabel, examLensMessage, keyMessage, lassoMessage,
  noteQueue, readyLensMessage, routeMessage, spotMessage, traceMessage, welcome, whatIfMessage,
  type Action, type BridgeFacts, type ClovMessage, type LensKey,
} from "@/lib/graphMode/messages";
import type { Scene } from "@/lib/graphMode/scene";
import type { Stage } from "@/lib/graphMode/status";
import type { Pt } from "@/lib/graphMode/camera";
import type { ExamLens, ServerExam } from "@/lib/graphMode/types";
import { placeGraph } from "./layout";
import type { GraphModeData } from "./useGraphModeData";
import { useMapTools } from "./useMapTools";

/** What the state asks of the camera; the screen fills it in. */
export type CameraCtx = { frame: (ids: string[]) => void; overview: () => void };

export type ExamView = ServerExam & { date: Date; lens: ExamLens | null };

export type FoldKey = "lens" | "result" | "map";

/** Lasso quizzes take this many concepts (7.8). */
export const LASSO_MIN = 2;
export const LASSO_MAX = 6;
/** A click on empty map reads the concepts this close, on screen (M35). */
const SPOT_RADIUS = 115;
const SPOT_MAX = 6;
const TOAST_MS = 2600;
/** An exam this close moves its course up Clov's notes (7.5). */
const EXAM_SOON_DAYS = 14;

type Options = {
  userId: string | null | undefined;
  semester: string;
  /** Drawing the dashboard's last graph while this screen's own read runs. */
  pending: boolean;
  camera: React.RefObject<CameraCtx | null>;
  /** Re-read the map after something stored changed (the plan). */
  reload: () => void;
};

function useToast() {
  const [toast, setToast] = React.useState<string | null>(null);
  const timer = React.useRef(0);
  const notify = React.useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setToast(text);
    timer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  return { toast, notify };
}

/** The lenses' answers, read off the map payload. */
function useLensFacts(data: GraphModeData, model: ReturnType<typeof mapModel>) {
  const server = data.server;
  return React.useMemo(() => {
    const lenses = server?.lenses ?? null;
    const exams: ExamView[] = (server?.exams ?? []).map((e) => ({
      ...e,
      date: new Date(`${e.due}T00:00:00`),
      lens: lenses?.exam.exams.find((x) => x.id === e.id) ?? null,
    }));
    const bridges: BridgeFacts[] = [];
    for (const b of server?.bridges ?? []) {
      const learn = model.concepts.get(b.a);
      const known = model.concepts.get(b.b);
      if (learn && known) bridges.push({ id: b.id, learn, known, why: b.why });
    }
    // The biggest lift first: the widest gap between what is known and what is not.
    bridges.sort((x, y) => (y.known.p - y.learn.p) - (x.known.p - x.learn.p));
    const planned = new Set((server?.plan ?? []).map((p) => p.node_id));
    return {
      lenses,
      exams,
      bridges,
      planned,
      ready: conceptsFor(model, lenses?.ready.ids ?? []),
      examSoon: new Set(exams.filter((e) => e.days <= EXAM_SOON_DAYS).map((e) => e.course_id)),
    };
  }, [server, model]);
}

/** What Clov is saying, and the notes it cycles through when left alone (M34). */
function useClov(queue: ClovMessage[], opening: ClovMessage, camera: Options["camera"]) {
  // Until something is said, Clov shows its opening line, which follows the
  // data (the dashboard's preview has no lens to speak for).
  const [said, setMessage] = React.useState<ClovMessage | null>(null);
  const message = said ?? opening;
  const [open, setOpen] = React.useState(true);
  // Bumped per message, so the panel restarts its typing even for equal text.
  const [turn, setTurn] = React.useState(0);
  const auto = React.useRef(true);
  const at = React.useRef(-1);

  const say = React.useCallback((m: ClovMessage, stay = false) => {
    auto.current = false;
    setMessage(m);
    setTurn((n) => n + 1);
    setOpen(true);
    if (!stay && m.focus?.length) camera.current?.frame(m.focus);
  }, [camera]);

  /** The next note in the queue; `byHand` is the student pressing "Another tip". */
  const nextNote = React.useCallback((byHand: boolean) => {
    if (!queue.length || (!byHand && !auto.current)) return;
    if (byHand) auto.current = false;
    at.current = (at.current + 1) % queue.length;
    // A note changes what Clov rings, never the view (the prototype's
    // `advance`): the student's own zoom and pan stay where they left them.
    setMessage(queue[at.current]);
    setTurn((n) => n + 1);
  }, [queue]);

  /** Typing in the input, or folding the panel, stops the cycle. */
  const hold = React.useCallback(() => {
    auto.current = false;
  }, []);

  return React.useMemo(
    () => ({ message, turn, open, setOpen, say, nextNote, hold }),
    [message, turn, open, say, nextNote, hold],
  );
}

export function useGraphMode(data: GraphModeData, { userId, semester, pending, camera, reload }: Options) {
  const model = React.useMemo(() => mapModel(data.nodes), [data.nodes]);
  const placed = React.useMemo(() => placeGraph(data.nodes, data.edges), [data.nodes, data.edges]);
  const courseName = React.useCallback(
    (id: string) => data.courses.find((c) => c.course_id === id)?.course_code || courseLabel(model.courses.get(id)?.name ?? "") || "this course",
    [data.courses, model],
  );
  const facts = useLensFacts(data, model);
  const { toast, notify } = useToast();
  const tools = useMapTools({ model, userId, semester, notify });
  const [colorMode, setColorMode] = useGraphColorMode();

  const queue = React.useMemo(() => noteQueue(model, facts.examSoon), [model, facts.examSoon]);
  // Graph Mode opens on Ready now, so Clov opens on what that lens found.
  const opening = React.useMemo(
    () => (facts.ready.length ? readyLensMessage(facts.ready, courseName) : welcome(0)),
    [facts.ready, courseName],
  );
  const clov = useClov(queue, opening, camera);
  const { say } = clov;

  const [lens, setLensState] = React.useState<LensKey | null>("ready");
  const [examId, setExamId] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [hoverId, setHoverId] = React.useState<string | null>(null);
  const [rowFocus, setRowFocus] = React.useState<string[] | null>(null);
  // Which panel row is pointed at: the pointer line starts from it (M36).
  const [rowKey, setRowKey] = React.useState<string | null>(null);
  const pointRow = React.useCallback((key: string | null, ids: string[] | null) => {
    setRowKey(key);
    setRowFocus(ids);
  }, []);
  const [bridgeHover, setBridgeHover] = React.useState<string | null>(null);
  const [keyHover, setKeyHover] = React.useState<Stage | null>(null);
  const [circled, setCircled] = React.useState<string[] | null>(null);
  /** The one course being shown, from Clov's "Show <course>" chip. */
  const [focusCourse, setFocusCourse] = React.useState<string | null>(null);
  const [lassoOn, setLassoOn] = React.useState(false);
  const [fold, setFold] = React.useState<Record<FoldKey, boolean>>({ lens: false, result: false, map: false });
  const [panelsShown, setPanelsShown] = React.useState(true);
  const [mapTab, setMapTab] = React.useState<"map" | "key">("map");

  const exam = facts.exams.find((e) => e.id === examId) ?? facts.exams[0] ?? null;
  const examOn = lens === "exam" && !pending ? exam : null;
  const whatIfOn = tools.pretendIds !== null;

  /** Each concept's status as drawn now: the server's, with what the open
   *  lens or the what-if says on top (7.1: slipping before the picked exam is
   *  drawn as Fading; what a what-if opens is drawn as Ready). */
  const stages = React.useMemo(() => {
    const out = new Map<string, Stage>();
    const risk = new Set(examOn?.lens?.at_risk ?? []);
    const opens = new Set(tools.whatIf?.opens.map((c) => c.id) ?? []);
    for (const c of model.concepts.values()) {
      out.set(c.id, opens.has(c.id) ? "ready" : risk.has(c.id) ? "fading" : c.stage);
    }
    return out;
  }, [model, examOn, tools.whatIf]);

  const examFacts = React.useCallback((e: ExamView) => {
    const then = e.lens?.then ?? {};
    const slipping = conceptsFor(model, e.lens?.at_risk ?? [])
      .map((concept) => ({ concept, then: then[concept.id] ?? concept.p }))
      .sort((a, b) => (b.concept.p - b.then) - (a.concept.p - a.then));
    return { name: `${courseName(e.course_id)} ${e.title}`, date: examDateLabel(e.date), covered: e.concept_ids.length, slipping };
  }, [model, courseName]);

  const setLens = React.useCallback((next: LensKey | null) => {
    const to = lens === next ? null : next;
    tools.clear();
    setCircled(null);
    setLassoOn(false);
    setFocusCourse(null);
    setLensState(to);
    if (to) reportEvent(userId, { event: "lens", lens: to });
    if (to === "ready") say(readyLensMessage(facts.ready, courseName));
    if (to === "exam" && exam) say(examLensMessage(examFacts(exam)));
    if (to === "bridges") {
      // Bridges span courses, so show the whole map.
      say(bridgesLensMessage(facts.bridges, courseName), true);
      camera.current?.overview();
    }
  }, [lens, tools, say, facts, courseName, exam, examFacts, camera, userId]);

  const pickExam = React.useCallback((id: string) => {
    setExamId(id);
    const e = facts.exams.find((x) => x.id === id);
    if (e) say(examLensMessage(examFacts(e)));
  }, [facts.exams, examFacts, say]);

  const togglePretend = React.useCallback(async (id: string) => {
    const cur = tools.pretendIds ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    const answer = await tools.setPicked(next);
    if (answer) say(whatIfMessage(answer, courseName), true);
  }, [tools, say, courseName]);

  const startWhatIf = React.useCallback(async (id?: string) => {
    setCircled(null);
    setLassoOn(false);
    setSelectedId(null);
    const answer = await tools.setPicked(id ? [id] : []);
    if (answer) say(whatIfMessage(answer, courseName), true);
  }, [tools, say, courseName]);

  const endTools = React.useCallback(() => {
    tools.clear();
    setCircled(null);
    // The concepts picked while pretending were selections too: none should
    // open as a card once the tool is gone.
    setSelectedId(null);
    say(welcome(facts.lenses?.ready.count ?? 0), true);
  }, [tools, say, facts.lenses]);

  const planThese = React.useCallback(async () => {
    const ids = tools.pretendIds ?? [];
    if (!userId || !ids.length) return;
    try {
      const out = await addToPlan(userId, ids, "what_if");
      const n = out.added.length;
      notify(n ? `Added ${n} ${n === 1 ? "concept" : "concepts"} to your plan. ${n === 1 ? "It leads" : "They lead"} the Ready now list.` : "Those are already in your plan.");
      tools.clear();
      reload();
    } catch {
      notify("Your plan didn't save. Try again.");
    }
  }, [tools, userId, notify, reload]);

  const selectConcept = React.useCallback((id: string | null) => {
    const c = id ? model.concepts.get(id) : null;
    if (c && whatIfOn) {
      void togglePretend(c.id);
      return;
    }
    setSelectedId(c ? c.id : null);
    if (c) say(conceptMessage(c, stages.get(c.id)));
  }, [model, whatIfOn, togglePretend, say, stages]);

  const selectCourse = React.useCallback((courseId: string) => {
    const mine = [...model.concepts.values()].filter((c) => c.courseId === courseId);
    const m = courseMessage(courseName(courseId), mine, courseId);
    say({ ...m, focus: mine.slice(0, 14).map((c) => c.id) });
  }, [model, courseName, say]);

  const pickKey = React.useCallback((stage: Stage) => {
    if (tools.tool.kind === "key" && tools.tool.stage === stage) {
      tools.pickKey(null);
      return;
    }
    tools.pickKey(stage);
    setCircled(null);
    const list = [...model.concepts.values()].filter((c) => stages.get(c.id) === stage).sort((a, b) => a.p - b.p);
    say(keyMessage(stage, list));
  }, [tools, model, stages, say]);

  const act = React.useCallback((a: Action): { learn?: MapConcept; quiz?: string[] } => {
    switch (a.kind) {
      case "quiz":
        return circled?.length ? { quiz: circled } : {};
      case "learn":
        return { learn: model.concepts.get(a.id) };
      case "route":
        setCircled(null);
        void tools.route(a.id).then((r) => r && say(routeMessage(r)));
        return {};
      case "trace":
        setCircled(null);
        void tools.trace(a.id).then((chain) => chain && say(traceMessage(chain)));
        return {};
      case "whatif":
        void startWhatIf(a.id);
        return {};
      case "concept": {
        const c = model.concepts.get(a.id);
        if (c) say({ ...conceptMessage(c, stages.get(c.id)), q: `More on ${c.name}` });
        return {};
      }
      case "lens":
        if (lens !== a.lens) setLens(a.lens);
        return {};
      case "course": {
        const hub = data.nodes.find((n) => n.is_subject_root && (n.course_id || n.id) === a.courseId);
        const mine = [...model.concepts.values()].filter((c) => c.courseId === a.courseId).map((c) => c.id);
        camera.current?.frame(hub ? [hub.id, ...mine] : mine);
        setFocusCourse((cur) => (cur === a.courseId ? null : a.courseId));
        return {};
      }
      case "plan":
        void planThese();
        return {};
      case "endWhatIf":
      case "clear":
        endTools();
        return {};
    }
  }, [model, tools, say, startWhatIf, stages, lens, setLens, planThese, endTools, data.nodes, camera, circled]);

  const toggleLasso = React.useCallback(() => {
    const on = !lassoOn;
    setLassoOn(on);
    if (!on) return;
    tools.clear();
    setCircled(null);
    notify("Draw a loop around the concepts you want to quiz together");
  }, [lassoOn, tools, notify]);

  /** A finished loop: the concepts inside it, and how many points it had. */
  const finishLasso = React.useCallback((ids: string[], points: number) => {
    if (points < 6) return notify("Draw a loop around the concepts you want to quiz");
    if (ids.length < LASSO_MIN) return notify(`Circle at least ${LASSO_MIN} concepts to quiz them together.`);
    if (ids.length > LASSO_MAX) return notify(`That loop holds ${ids.length} concepts. Circle ${LASSO_MAX} or fewer to quiz them together.`);
    tools.clear();
    setCircled(ids);
    setLassoOn(false);
    // The student has just drawn round them: Clov speaks, the view stays.
    say(lassoMessage(ids.flatMap((id) => model.concepts.get(id) ?? []), courseName), true);
  }, [tools, notify, say, model, courseName]);

  /** A click on empty map: close an open card, else have Clov read the spot. */
  const tapAt = React.useCallback((world: Pt, zoom: number) => {
    if (selectedId) return setSelectedId(null);
    if (whatIfOn || pending) return;
    const far = SPOT_RADIUS / zoom;
    const near = (c: MapConcept) => {
      const p = placed.pos.get(c.id);
      return p ? Math.hypot(p.x - world.x, p.y - world.y) : Infinity;
    };
    const hits = [...model.concepts.values()].filter((c) => near(c) < far).sort((a, b) => near(a) - near(b)).slice(0, SPOT_MAX);
    if (!hits.length) return notify("Nothing there yet. Click closer to some concepts.");
    if (hits.length === 1) return say({ ...conceptMessage(hits[0], stages.get(hits[0].id)), q: "What about this one?" });
    say(spotMessage(hits, courseName));
  }, [selectedId, whatIfOn, pending, placed, model, notify, say, stages, courseName]);

  const pointBridge = React.useCallback((b: BridgeFacts) => say(bridgeMessage(b, courseName), true), [say, courseName]);

  const toggleFold = React.useCallback((key: FoldKey) => setFold((f) => ({ ...f, [key]: !f[key] })), []);
  const allFolded = fold.lens && fold.result && fold.map && !clov.open;
  const foldAll = React.useCallback(() => {
    const to = !allFolded;
    setFold({ lens: to, result: to, map: to });
    clov.setOpen(!to);
  }, [allFolded, clov]);

  const keyStage = keyHover ?? (tools.tool.kind === "key" ? tools.tool.stage : null);
  const hoverable = hoverId && !whatIfOn && !lassoOn ? model.concepts.get(hoverId) : null;
  // The bridges being pointed at: a hovered row's, else every bridge ending
  // on the hovered concept, else the one Clov is on.
  const activeBridges = React.useMemo(() => {
    if (lens !== "bridges") return [];
    if (bridgeHover) return facts.bridges.filter((b) => b.id === bridgeHover);
    const onHovered = hoverId ? facts.bridges.filter((b) => b.learn.id === hoverId || b.known.id === hoverId) : [];
    if (onHovered.length) return onHovered;
    const clovOn = clov.open ? clov.message.bridgeId : null;
    return facts.bridges.filter((b) => b.id === clovOn);
  }, [lens, bridgeHover, hoverId, facts.bridges, clov.open, clov.message]);

  const scene: Scene = React.useMemo(() => {
    const ids = (cs: MapConcept[]) => new Set(cs.map((c) => c.id));
    const bridgeEnds = new Set(facts.bridges.flatMap((b) => [b.learn.id, b.known.id]));
    const onBridge = lens === "bridges" && !!hoverable && bridgeEnds.has(hoverable.id);
    return {
      hover: hoverable && !onBridge
        ? { id: hoverable.id, up: ids(reach(model, hoverable.id, "pre")), down: ids(reach(model, hoverable.id, "post")) }
        : null,
      rowFocus: rowFocus ? new Set(rowFocus) : null,
      keyStage,
      talk: new Set(clov.open ? clov.message.focus ?? [] : []),
      trace: tools.tool.kind === "trace" ? tools.tool.chain.map((c) => c.id) : null,
      route: tools.tool.kind === "route"
        ? { stops: ids(tools.tool.route.stops), from: tools.tool.route.from?.id ?? null }
        : null,
      whatIf: tools.whatIf ? { picked: ids(tools.whatIf.picked), opens: ids(tools.whatIf.opens), further: tools.whatIfFurther } : null,
      circled: circled ? new Set(circled) : null,
      lens: pending ? null : lens,
      course: focusCourse,
      ready: new Set(facts.lenses?.ready.ids ?? []),
      exam: examOn ? { courseId: examOn.course_id, covered: new Set(examOn.concept_ids), atRisk: new Set(examOn.lens?.at_risk ?? []) } : null,
      bridge: lens === "bridges"
        ? { ends: bridgeEnds, active: new Set(activeBridges.flatMap((b) => [b.learn.id, b.known.id])) }
        : null,
    };
  }, [facts, lens, hoverable, model, rowFocus, keyStage, clov.open, clov.message, tools.tool, tools.whatIf, tools.whatIfFurther, circled, pending, examOn, activeBridges, focusCourse]);

  // One object for as long as nothing in it changes, so the panels (memoised)
  // skip the renders that only the map needs: a zoom step, a pan.
  const { tool, whatIf, asking } = tools;
  return React.useMemo(() => ({
    model, placed, courseName, stages, scene, pending,
    ...facts, lens, setLens, exam, examOn, pickExam, activeBridges, pointBridge, setBridgeHover,
    tool, whatIf, asking, whatIfOn, startWhatIf, togglePretend, endTools, planThese, act,
    selectedId, selectConcept, selectCourse, hoverId, setHoverId, rowFocus, rowKey, pointRow,
    pickKey, keyStage, setKeyHover, mapTab, setMapTab,
    focusCourse, setFocusCourse, circled, setCircled, lassoOn, toggleLasso, finishLasso, tapAt,
    clov, toast, notify,
    fold, toggleFold, allFolded, foldAll, panelsShown, setPanelsShown,
    colorMode, setColorMode,
  }), [
    model, placed, courseName, stages, scene, pending,
    facts, lens, setLens, exam, examOn, pickExam, activeBridges, pointBridge,
    tool, whatIf, asking, whatIfOn, startWhatIf, togglePretend, endTools, planThese, act,
    selectedId, selectConcept, selectCourse, hoverId, rowFocus, rowKey, pointRow,
    pickKey, keyStage, mapTab,
    focusCourse, circled, lassoOn, toggleLasso, finishLasso, tapAt,
    clov, toast, notify,
    fold, toggleFold, allFolded, foldAll, panelsShown,
    colorMode, setColorMode,
  ]);
}

export type GraphModeState = ReturnType<typeof useGraphMode>;
