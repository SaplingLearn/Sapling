"use client";

/**
 * Graph Mode's state: which lens is on, what Clov is saying, and the one tool
 * (trace, route, what-if, key filter) that is currently drawn on the map. The
 * tools are exclusive: starting one clears the others, as in the prototype.
 */
import React from "react";
import { buildModel, type Concept, type GraphModel } from "@/lib/graphMode/model";
import { atRisk } from "@/lib/graphMode/forecast";
import { stageOf, type Stage } from "@/lib/graphMode/status";
import { routeTo, traceChain, whatIf, type Route } from "@/lib/graphMode/paths";
import { findBridges, type Bridge } from "@/lib/graphMode/bridges";
import { examSlips, examsFrom, serverExams, type Exam, type ExamRow } from "@/lib/graphMode/exams";
import {
  conceptMessage, keyMessage, routeMessage, traceMessage, welcome, whatIfMessage,
  type Action, type ClovMessage,
} from "@/lib/graphMode/messages";
import { placeGraph, type Placed } from "./layout";
import type { GraphModeData } from "./useGraphModeData";

export type Lens = "ready" | "exam" | "bridges";
type Tool = { kind: "none" } | { kind: "trace"; chain: Concept[] } | { kind: "route"; route: Route } | { kind: "key"; stage: Stage };

const NONE: Tool = { kind: "none" };

export type GraphModeState = ReturnType<typeof useGraphMode>;

function readyRows(m: GraphModel): Concept[] {
  return [...m.concepts.values()].filter((c) => c.ready).sort((a, b) => b.down - a.down || b.p - a.p).slice(0, 3);
}

/** `lit`: the student picked the lens. Graph Mode opens on Ready now (its
 *  panels are up, as in the design) without fading the map; picking a lens
 *  lights what it found. */
function useLensData(model: GraphModel, data: GraphModeData, lens: Lens | null, examId: string | null, lit: boolean) {
  // The server's exams where we have them: it reads them with the backend's
  // own strict rule and knows each course's topic checklist, which the client
  // cannot. `examsFrom` is the preview's fallback only.
  const exams = React.useMemo(
    () => (data.server ? serverExams(data.server.exams) : examsFrom(data.assignments, data.courses)),
    [data],
  );
  const bridges = React.useMemo(() => findBridges(model), [model]);
  const ready = React.useMemo(() => readyRows(model), [model]);
  const exam: Exam | null = exams.find((e) => e.id === examId) ?? exams[0] ?? null;
  const slips: ExamRow[] = React.useMemo(() => (exam ? examSlips(model, exam) : []), [model, exam]);
  const examRisk = React.useMemo(() => {
    const out = new Set<string>();
    if (!lit || lens !== "exam" || !exam) return out;
    // Where the server named the concepts (a topic checklist links them to
    // this exam), light only those. Without one it said so with
    // `coverage: "course"`, and the whole course is the honest answer.
    const covered = exam.conceptIds ? new Set(exam.conceptIds) : null;
    const onExam = (c: Concept) => (covered ? covered.has(c.id) : c.courseId === exam.courseId);
    for (const c of model.concepts.values()) if (onExam(c) && atRisk(c, exam.days)) out.add(c.id);
    return out;
  }, [model, lit, lens, exam]);
  const lensFocus = React.useMemo<Set<string> | null>(() => {
    if (!lit) return null;
    if (lens === "ready") return new Set([...model.concepts.values()].filter((c) => c.ready).map((c) => c.id));
    if (lens === "exam") return examRisk;
    if (lens === "bridges") return new Set(bridges.flatMap((b) => [b.strong.id, b.weak.id]));
    return null;
  }, [lit, lens, model, examRisk, bridges]);
  return { exams, exam, slips, bridges, ready, examRisk, lensFocus };
}

export function useGraphMode(data: GraphModeData) {
  const model = React.useMemo(() => buildModel(data.nodes, data.edges), [data]);
  const placed: Placed = React.useMemo(() => placeGraph(data.nodes, data.edges), [data]);
  const courseName = React.useCallback(
    (id: string) => data.courses.find((c) => c.course_id === id)?.course_code || model.courses.get(id)?.name || "this course",
    [data.courses, model],
  );

  const [lens, setLensState] = React.useState<Lens | null>("ready");
  const [lensLit, setLensLit] = React.useState(false);
  const [examId, setExamId] = React.useState<string | null>(null);
  const [tool, setTool] = React.useState<Tool>(NONE);
  const [pretend, setPretend] = React.useState<ReadonlySet<string> | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [hoverId, setHoverId] = React.useState<string | null>(null);
  const [bridgeHover, setBridgeHover] = React.useState<Bridge | null>(null);
  const [message, setMessage] = React.useState<ClovMessage>(() => welcome(model));

  const lensData = useLensData(model, data, lens, examId, lensLit);
  // The server decides a concept's stage (`services/graph_mode/status.py`).
  // `stageOf` is used only where the server has not spoken: the preview, and
  // a concept the exam lens is overriding — that override is the lens's, and
  // the server cannot know which exam the student has picked.
  const serverStage = React.useMemo(() => {
    const out = new Map<string, Stage>();
    for (const n of data.nodes) {
      const stage = (n as { stage?: Stage }).stage;
      if (stage) out.set(n.id, stage);
    }
    return out;
  }, [data.nodes]);
  const stages = React.useMemo(() => {
    const out = new Map<string, Stage>();
    for (const c of model.concepts.values()) {
      const risk = lensData.examRisk.has(c.id);
      const fromServer = risk ? undefined : serverStage.get(c.id);
      out.set(c.id, fromServer ?? stageOf(c, risk));
    }
    return out;
  }, [model, serverStage, lensData.examRisk]);
  const wi = React.useMemo(() => (pretend ? whatIf(model, pretend) : null), [model, pretend]);

  const clearTools = React.useCallback(() => {
    setTool(NONE);
    setPretend(null);
  }, []);

  const say = React.useCallback((m: ClovMessage) => setMessage(m), []);

  const startWhatIf = React.useCallback((id?: string) => {
    setTool(NONE);
    const next = new Set<string>(id ? [id] : []);
    setPretend(next);
    say(whatIfMessage(whatIf(model, next), courseName));
  }, [model, courseName, say]);

  const togglePretend = React.useCallback((id: string) => {
    const next = new Set(pretend ?? []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPretend(next);
    say(whatIfMessage(whatIf(model, next), courseName));
  }, [pretend, model, courseName, say]);

  const act = React.useCallback((a: Action): { learn?: Concept } => {
    switch (a.kind) {
      case "learn":
        return { learn: model.concepts.get(a.id) };
      case "route": {
        const r = routeTo(model, a.id);
        if (r) {
          setPretend(null);
          setTool({ kind: "route", route: r });
          say(routeMessage(r));
        }
        return {};
      }
      case "trace": {
        const chain = traceChain(model, a.id);
        if (chain) {
          setPretend(null);
          setTool({ kind: "trace", chain });
          say(traceMessage(chain));
        }
        return {};
      }
      case "whatif":
        startWhatIf(a.id);
        return {};
      case "endWhatIf":
      case "clear":
        clearTools();
        // The concepts picked while pretending were selections too: none
        // should open as a card once the tool is gone.
        setSelectedId(null);
        say(welcome(model));
        return {};
    }
  }, [model, say, startWhatIf, clearTools]);

  const selectConcept = React.useCallback((id: string | null) => {
    setSelectedId(id);
    const c = id ? model.concepts.get(id) : null;
    if (!c) return;
    if (pretend) {
      togglePretend(c.id);
      return;
    }
    say(conceptMessage(model, c, stages.get(c.id) ?? "new", !!traceChain(model, c.id)));
  }, [model, stages, pretend, togglePretend, say]);

  const pickKey = React.useCallback((stage: Stage) => {
    if (tool.kind === "key" && tool.stage === stage) {
      setTool(NONE);
      return;
    }
    setPretend(null);
    setTool({ kind: "key", stage });
    const list = [...model.concepts.values()].filter((c) => stages.get(c.id) === stage).sort((a, b) => a.p - b.p);
    say(keyMessage(stage, list));
  }, [tool, model, stages, say]);

  const setLens = React.useCallback((next: Lens | null) => {
    setLensState((cur) => (cur === next ? null : next));
    setLensLit(true);
    // A lens answers for the whole map: drop a key filter that would hide it.
    setTool((t) => (t.kind === "key" ? NONE : t));
  }, []);

  const focus: ReadonlySet<string> | null = React.useMemo(() => {
    if (tool.kind === "trace") return new Set(tool.chain.map((c) => c.id));
    if (tool.kind === "route") return new Set(tool.route.stops.map((c) => c.id));
    if (tool.kind === "key") return new Set([...stages].filter(([, s]) => s === tool.stage).map(([id]) => id));
    if (wi && wi.picked.length) return new Set([...wi.picked, ...wi.opens].map((c) => c.id));
    if (bridgeHover) return new Set([bridgeHover.strong.id, bridgeHover.weak.id]);
    return lensData.lensFocus;
  }, [tool, stages, wi, bridgeHover, lensData.lensFocus]);

  return {
    model, placed, courseName, stages, focus, message, say,
    lens, setLens, examId, setExamId, ...lensData,
    tool, wi, whatIfOn: pretend !== null, startWhatIf, act,
    selectedId, selectConcept, hoverId, setHoverId, bridgeHover, setBridgeHover, pickKey,
  };
}
