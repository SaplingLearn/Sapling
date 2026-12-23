"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import type { LoopGoal } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import styles from "./LoopLearn.module.css";
import { Button, SearchField } from "@/components/ui";
import { PICK_LIST } from "@/components/quizV2/launcher/PickList";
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

/** The goal's concept rows: the course's concepts whose name matches the
 *  search, in course order, and every checked one wherever it sits, so a
 *  pick never hides behind the search. */
export function goalTargetsShown<T extends { id: string; name: string }>(nodes: readonly T[], query: string, checked: readonly string[]): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...nodes];
  const kept = new Set(checked);
  return nodes.filter((n) => kept.has(n.id) || n.name.toLowerCase().includes(needle));
}

/** A concept row in the scrolling list: the quiz's advanced picker's row
 *  (quizV2/launcher/PickList.tsx), around a real checkbox. */
const TARGET_ROW = "flex min-h-10 cursor-pointer items-center gap-3 px-3 text-base font-medium text-text hover:bg-bg-subtle " +
  "has-focus-visible:bg-bg-subtle has-disabled:cursor-not-allowed has-disabled:text-text-muted has-disabled:hover:bg-transparent";

/** The course's concepts to pick from: a search over one scrolling box (the
 *  quiz's advanced picker, quizV2/launcher/ConceptPicker.tsx). A checked
 *  concept stays listed whatever the search says. */
function GoalTargets({ nodes, confirmed, onToggle }: {
  nodes: GraphNode[];
  confirmed: readonly string[];
  onToggle: (id: string, on: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  if (nodes.length === 0) return null;
  const listed = goalTargetsShown(nodes, query, confirmed);
  const matching = query.trim() ? listed.filter((n) => !confirmed.includes(n.id)).length : 0;
  return (
    <>
      <SearchField value={query} onChange={setQuery} label="Search concepts" placeholder="Search this course's concepts"
        size="sm" className="mb-2" testid="loop-goal-search"
        status={query.trim() ? `${matching} ${matching === 1 ? "concept matches" : "concepts match"}` : ""} />
      <div className={PICK_LIST} data-testid="loop-goal-targets">
        {listed.map((node) => {
          const checked = confirmed.includes(node.id);
          return (
            <label key={node.id} className={TARGET_ROW}>
              <input type="checkbox" checked={checked} data-testid={`loop-goal-target-${node.id}`} className="shrink-0 accent-accent"
                disabled={!checked && confirmed.length >= LOOP_GOAL_MAX_TARGETS}
                onChange={(event) => onToggle(node.id, event.target.checked)} />
              <span className="min-w-0 flex-1 truncate" title={node.name}>{node.name}</span>
            </label>
          );
        })}
        {query.trim() && matching === 0 && (
          <p className="m-0 px-3 py-4 text-md text-text-muted" data-testid="loop-goal-search-empty">
            No other concept matches that search.
          </p>
        )}
      </div>
    </>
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
            <GoalTargets nodes={nodes} confirmed={confirmed} onToggle={(id, on) => setTargets((current) => on
              ? [...current, id] : current.filter((t) => t !== id))} />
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
