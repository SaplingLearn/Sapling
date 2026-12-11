"use client";
// New plan's form and its "Your plan" card, once the options are in: every
// choice pre-filled, so the card shows a plan before the student touches a
// thing. The form is four numbered steps, top to bottom: what the plan is
// for, its concepts, its sessions, a note. They stagger in once, on first show.
import React, { useMemo } from "react";
import { motion } from "framer-motion";
import type { GraphEdge } from "@/lib/data";
import { useMotionPresets } from "@/lib/motion";
import type { PlanOptions } from "@/lib/plans/types";
import { TUTOR_NAME } from "@/lib/tutorName";
import { skillByIdOf } from "@/lib/plans/usePlans";
import type { PlanPageProps } from "../pageProps";
import { PAGE_GRID, PlanField } from "./bits";
import { ConceptField } from "./ConceptField";
import { capNote, isoDay, oneSessionNote, overNote, shownDays, stripDays, unlinkedNote } from "./model";
import { PreviewCard } from "./PreviewCard";
import { SessionsField } from "./SessionsField";
import { TargetField } from "./TargetField";
import { useCreatePlan } from "./useCreatePlan";
import { useNewPlanForm, type NewPlanState } from "./useNewPlanForm";

type FormProps = Pick<PlanPageProps, "userId" | "nodes" | "onCreated" | "onStartSession" | "onOpenPlan" | "pick"> & {
  courseId: string;
  code: string;
  options: PlanOptions;
  edges: readonly GraphEdge[];
  /** The course's roadmap categories; null while they load. */
  categories: Map<string, string> | null;
  today: Date;
  head: React.ReactNode;
};

const NO_CATEGORIES: Map<string, string> = new Map();

/** The note's prompt: the same in every course, naming nothing of one. */
const NOTE_PLACEHOLDER = `Anything ${TUTOR_NAME} should know: what confuses you, a lecture that lost you…`;

/** The week strip's props: the days and which hold sessions. */
function useStrip(state: NewPlanState, today: Date) {
  const { form, target, preview, held, actions } = state;
  return useMemo(() => {
    const previewDates = (preview.data?.sessions ?? []).flatMap((s) => (s.date ? [s.date] : []));
    const sessionDays = shownDays(form, previewDates);
    const { days, examDay } = stripDays(today, target?.date ?? null, sessionDays);
    return {
      days, examDay, sessionDays, held, today: isoDay(today),
      examWord: target?.kind === "assignment" ? "Assignment" : "Exam",
      onTap: (day: string) => actions.tapDay(day, sessionDays),
    };
  }, [form, target, preview.data, held, actions, today]);
}

export function NewPlanForm(props: FormProps) {
  const { userId, courseId, code, options, nodes, edges, categories, today, head } = props;
  const m = useMotionPresets();
  const state = useNewPlanForm({ userId, courseId, options, nodes, edges, categories: categories ?? NO_CATEGORIES, today, pick: props.pick });
  const { form, target, concepts, picked, needed, preview, actions } = state;
  const strip = useStrip(state, today);
  const creating = useCreatePlan({ userId, courseId, onCreated: props.onCreated, onStartSession: props.onStartSession });
  const names = useMemo(() => new Map(nodes.map((n) => [n.id, n.name])), [nodes]);
  const skill = useMemo(() => skillByIdOf(nodes.filter((n) => n.course_id === courseId)), [nodes, courseId]);
  if (!target) return null;
  const create = (start: boolean) => {
    const draft = state.draft();
    if (draft) void creating.create(draft, start);
  };
  return (
    <motion.div variants={m.list.container} initial="hidden" animate="shown"
      className={PAGE_GRID}>
      <form aria-labelledby="new-plan-title" onSubmit={(e) => e.preventDefault()} className="flex min-w-0 flex-col gap-7.5">
        <motion.div variants={m.list.item}>{head}</motion.div>
        <motion.div variants={m.list.item}>
          <TargetField targets={options.targets} value={form.targetIndex} defaultIndex={options.default_index} onChange={actions.pickTarget} />
        </motion.div>
        <motion.div variants={m.list.item}>
          <ConceptField concepts={concepts} courseId={courseId} code={code} picked={picked} needed={needed} max={state.max}
            loading={categories === null} unlinked={unlinkedNote(target, concepts)}
            capped={capNote(target, concepts, state.max, code)} over={overNote(picked.length, state.max)}
            onToggle={actions.toggleConcept} onSelectAll={actions.selectAll} onClearAll={actions.clearAll} />
        </motion.div>
        <motion.div variants={m.list.item}>
          <SessionsField options={options} count={form.count} oneDay={oneSessionNote(target, today)} checkIn={form.checkIn} practice={form.practice} strip={strip}
            onCount={actions.setCount} onCheckIn={actions.setCheckIn} onPractice={actions.setPractice} />
        </motion.div>
        <motion.div variants={m.list.item}>
          <PlanField step={4} label="Anything else?" hint={`Optional. ${TUTOR_NAME} reads it before every session.`}>
            <textarea className="field min-h-16 resize-y leading-normal" aria-label={`A note for ${TUTOR_NAME}`} data-testid="new-plan-note"
              placeholder={NOTE_PLACEHOLDER} maxLength={options.note_max}
              value={form.note} onChange={(e) => actions.setNote(e.target.value)} />
          </PlanField>
        </motion.div>
      </form>
      <PreviewCard target={target} preview={preview} picked={picked} max={state.max} count={form.count}
        beliefOf={(id) => skill.get(id) ?? null} nameOf={(id) => names.get(id) ?? ""} today={today} code={code}
        busy={creating.busy} error={creating.error} onCreate={create}
        onOpenPlan={(plan) => void props.onOpenPlan(plan).catch(() => creating.openFailed(plan))} />
      {creating.crisisDialog}
    </motion.div>
  );
}
