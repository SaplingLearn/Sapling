"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import type { LoopGoal } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import styles from "./LoopLearn.module.css";
import { Button } from "@/components/ui";
import { LOOP_GOAL_MAX_TARGETS, LOOP_GOAL_TEXT_MAX, PRESS_CLASS } from "./loopShared";

/** The session's goal under the stepper. The whole-course default says
 *  nothing (the redesign's "say each fact once": no goal is the normal case),
 *  and neither does the load; only a goal or a failed read is shown. */
export function ScopeSummary({ error, ready, goal, names, onRetry }: {
  error: boolean;
  ready: boolean;
  goal: LoopGoal | null;
  names: Map<string, string>;
  onRetry: () => void;
}) {
  if (!error && (!ready || !goal)) return null;
  return (
    <div className={styles.scopeSummary} data-testid="loop-goal-summary">
      {error ? <><span>Couldn&apos;t load your goal. </span>
        <Button data-testid="loop-goal-retry" size="sm" className={PRESS_CLASS} onClick={onRetry}>Try again</Button></>
        : goal && <><strong>Goal: </strong>{goal.text || goal.target_node_ids.map((id) => names.get(id) ?? "Selected concept").join(", ")}</>}
    </div>
  );
}

export function GoalEditor({ goal, nodes, busy, error, onSave, onCancel, loadingNodes = false, nodesError = false, onRetryNodes }: {
  goal: LoopGoal | null;
  nodes: GraphNode[];
  busy: boolean;
  error: string | null;
  onSave: (goal: LoopGoal | null) => void;
  onCancel: () => void;
  loadingNodes?: boolean;
  nodesError?: boolean;
  onRetryNodes?: () => void;
}) {
  const [text, setText] = useState(goal?.text ?? "");
  const [targets, setTargets] = useState(goal?.target_node_ids ?? []);
  const [wholeCourse, setWholeCourse] = useState(false);
  const firstField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { firstField.current?.focus(); }, []);
  const m = useMotionPresets();
  const available = new Set(nodes.map((n) => n.id));
  const confirmed = targets.filter((id) => available.has(id));
  const canSave = !busy && (wholeCourse || (!loadingNodes && !nodesError && confirmed.length > 0 && confirmed.length <= LOOP_GOAL_MAX_TARGETS));
  return (
    <div className={styles.scopeEditor}>
      <form className={`card ${styles.scopeCard}`} aria-label="Learning goal" onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave(wholeCourse ? null : { text: text.trim(), target_node_ids: confirmed });
      }}>
        <h2 className="h-serif m-0 text-2xl">What do you want to learn?</h2>
        <p className="m-0 text-base text-text-dim">
          Say what you want to learn, then pick the concepts it covers. The tutor checks those and what they build on.
        </p>
        <label htmlFor="loop-goal-text">Your goal in your own words</label>
        <textarea ref={firstField} id="loop-goal-text" data-testid="loop-goal-text" value={text} maxLength={LOOP_GOAL_TEXT_MAX} rows={3}
          disabled={busy || wholeCourse} className={styles.scopeText} onChange={(event) => setText(event.target.value)}
          placeholder="For example: explain how negative numbers are represented" />
        <fieldset disabled={busy} className={styles.scopeFieldset}>
          <legend>What to cover</legend>
          <label className={styles.scopeOption}>
            <input type="radio" data-testid="loop-goal-whole-course" name="loop-goal-scope" checked={wholeCourse} onChange={() => setWholeCourse(true)} />
            <span>Explore the whole course</span>
          </label>
          <label className={styles.scopeOption}>
            <input type="radio" data-testid="loop-goal-selected-concepts" name="loop-goal-scope" checked={!wholeCourse} onChange={() => setWholeCourse(false)} />
            <span>Focus on selected concepts</span>
          </label>
        </fieldset>
        {/* Switching scope opens or closes the concept list in place. */}
        <AnimatePresence initial={false}>
        {!wholeCourse && (
          <motion.div key="targets" {...m.collapse}>
          <fieldset disabled={busy} className={styles.scopeFieldset}>
            <legend>Pick concepts</legend>
            <p className="mx-0 mt-1 mb-2.5 text-md text-text-dim">
              Only this course&apos;s concepts are listed. Your words above don&apos;t pick any.
            </p>
            {loadingNodes && <p role="status">Loading course concepts…</p>}
            {nodesError && <div role="alert"><p>Couldn&apos;t load this course&apos;s concepts.</p>
              <Button data-testid="loop-goal-retry-concepts" size="sm" className={PRESS_CLASS} disabled={busy} onClick={onRetryNodes}>Retry course concepts</Button></div>}
            <div className={styles.scopeOptions}>
              {nodes.map((node) => (
                <label key={node.id} className={styles.scopeOption}>
                  <input type="checkbox" checked={confirmed.includes(node.id)} data-testid={`loop-goal-target-${node.id}`}
                    disabled={!confirmed.includes(node.id) && confirmed.length >= LOOP_GOAL_MAX_TARGETS}
                    onChange={(event) => setTargets((current) => event.target.checked
                      ? [...current, node.id] : current.filter((id) => id !== node.id))} />
                  <span>{node.name}</span>
                </label>
              ))}
            </div>
            {nodes.length === 0 && !loadingNodes && !nodesError && <p role="status">No target concepts are available for this course yet. You can explore the whole course or add material in Library.</p>}
            <p role="status" className="mx-0 mt-2.5 mb-0 text-md">{confirmed.length} of {LOOP_GOAL_MAX_TARGETS} selected</p>
          </fieldset>
          </motion.div>
        )}
        </AnimatePresence>
        {error && <p role="alert" className="m-0 text-base text-err">{error}</p>}
        <div className={styles.scopeActions}>
          <Button type="submit" variant="primary" className={PRESS_CLASS} disabled={!canSave} data-testid="loop-goal-save">{busy ? "Saving…" : "Save goal"}</Button>
          <Button data-testid="loop-goal-cancel" variant="ghost" className={PRESS_CLASS} disabled={busy} onClick={onCancel}>Cancel</Button>
        </div>
        <p className="m-0 text-sm text-text-muted">
          Your earlier answers still count. You may get a short check-in before you start.
        </p>
      </form>
    </div>
  );
}
