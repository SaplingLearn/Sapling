"use client";

/**
 * Everything the canvas, the overlay and the minimap draw per node, worked
 * out once per render from the scene and the zoom (`lib/graphMode/look.ts`),
 * plus the facts the on-map labels need.
 */
import React from "react";
import type { GraphNode } from "@/lib/data";
import { looksFor, type Badge, type Look } from "@/lib/graphMode/look";
import type { MapConcept } from "@/lib/graphMode/mapModel";
import { examDateLabel } from "@/lib/graphMode/messages";
import type { WhisperFacts } from "@/lib/graphMode/scene";
import type { ExamView, GraphModeState } from "./useGraphMode";
import type { Stage } from "./useStage";

/** Ready now labels its first five; By exam day its four biggest slips (M24). */
const READY_LABELS = 5;
const EXAM_LABELS = 4;
/** Sizes ease toward the exam-day forecast at this rate per frame (M22). */
const EXAM_EASE = 0.09;

/** 0 → 1 while an exam is picked, eased; back to 0 when the lens closes. */
function useExamEase(on: boolean, stage: Stage, reduced: boolean): number {
  const [f, setF] = React.useState(0);
  const cur = React.useRef(0);
  const { onFrame } = stage;
  React.useEffect(() => {
    const target = on ? 1 : 0;
    return onFrame((_, k) => {
      const d = target - cur.current;
      if (d === 0) return;
      cur.current = reduced || Math.abs(d) < 0.004 ? target : cur.current + d * Math.min(1, EXAM_EASE * k);
      setF(cur.current);
    });
  }, [on, reduced, onFrame]);
  return f;
}

type BadgeFacts = Pick<GraphModeState, "pending" | "lens" | "lenses" | "exams" | "exam" | "bridges">;

/** Each course's badge under the open lens (U6). */
function badgesFor({ pending, lens, lenses, exams, exam, bridges }: BadgeFacts): Map<string, Badge> {
  const out = new Map<string, Badge>();
  if (pending) return out;
  if (lens === "ready") {
    for (const [courseId, n] of Object.entries(lenses?.ready.by_course ?? {})) out.set(courseId, { text: `${n} ready now`, tone: "ready" });
  }
  if (lens === "exam") {
    // Each course's next exam, or the picked one where it is that course's.
    for (const e of exams) {
      if (out.has(e.course_id) && exam?.id !== e.id) continue;
      const slipping = e.lens?.at_risk.length ?? 0;
      out.set(e.course_id, {
        text: `${e.title} ${examDateLabel(e.date)}${e.days > 0 ? ` · ${slipping} slipping` : ""}`,
        tone: exam?.course_id === e.course_id ? "exam" : "quiet",
      });
    }
  }
  if (lens === "bridges") {
    const counts = new Map<string, number>();
    for (const b of bridges) {
      for (const courseId of new Set([b.learn.courseId, b.known.courseId])) counts.set(courseId, (counts.get(courseId) ?? 0) + 1);
    }
    for (const [courseId, n] of counts) out.set(courseId, { text: `${n} ${n === 1 ? "bridge" : "bridges"}`, tone: "bridges" });
  }
  return out;
}

export function useLooks(gm: GraphModeState, stage: Stage, nodes: GraphNode[], reduced: boolean, pretend: number): { looks: Look[]; facts: WhisperFacts } {
  const { s, lean } = stage.zoom;
  const { scene, placed, model, stages, colorMode, hoverId, rowFocus, clov, courseName, pending, examOn, lens, lenses, exams, exam, bridges, ready } = gm;

  // The exam whose forecast sizes the map: kept while it eases back out.
  const [held, setHeld] = React.useState<ExamView | null>(examOn);
  if (examOn && examOn !== held) setHeld(examOn);
  const ease = useExamEase(!!examOn, stage, reduced);

  const belief = React.useCallback((c: MapConcept) => {
    const then = ease > 0 && held?.lens?.then[c.id];
    return typeof then === "number" ? c.p + (then - c.p) * ease : c.p;
  }, [held, ease]);

  const near = React.useMemo(() => {
    const out = new Set<string>();
    if (hoverId) out.add(hoverId);
    if (rowFocus?.length === 1) out.add(rowFocus[0]);
    const talk = clov.open ? clov.message.focus : undefined;
    if (talk?.length === 1) out.add(talk[0]);
    return out;
  }, [hoverId, rowFocus, clov.open, clov.message]);

  const badges = React.useMemo(() => badgesFor({ pending, lens, lenses, exams, exam, bridges }), [pending, lens, lenses, exams, exam, bridges]);

  const looks = React.useMemo(
    () => looksFor(nodes, placed.pos, {
      s, lean, scene, hoverId, near, stages, belief, badges, courseName,
      mastery: colorMode === "mastery",
      showTiles: !pending,
      concepts: model.concepts,
    }),
    [nodes, placed, s, lean, scene, hoverId, near, stages, belief, badges, courseName, colorMode, pending, model],
  );

  const facts: WhisperFacts = React.useMemo(() => {
    const examTop = new Map<string, number>();
    for (const r of (examOn?.lens?.rows ?? []).slice(0, EXAM_LABELS)) examTop.set(r.concept_id, r.then);
    return {
      readyTop: new Set(ready.slice(0, READY_LABELS).map((c) => c.id)),
      examTop,
      examDate: examOn ? examDateLabel(examOn.date) : "",
      pretend,
    };
  }, [examOn, ready, pretend]);

  return { looks, facts };
}
