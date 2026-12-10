"use client";
/**
 * The dashboard's concept card: one card beside a node, the way the
 * calendar's card sits beside an event (ui/Popover, which flips and shifts
 * it to stay on screen and follows the node as the graph settles or pans).
 *
 * Hovering a node peeks it: the card's head only (course, name, mastery,
 * status and when it was last studied, then what it needs first and
 * unlocks), not focusable and not in the way of the pointer. The status is
 * the Study page's, with Graph Mode's tile beside it (`lib/graphMode/facts`),
 * so a concept reads the same on the home graph, in Graph Mode and on Study. Clicking the node opens the SAME card: its head stays put
 * (the card is aligned to the node's top) and the rest grows down out of it,
 * the actions first: Learn this, Quick quiz (with the learning loop on:
 * Teach, Quiz, Cards and Guide, W8.2), then any tools the host adds (Graph
 * Mode's map tools), its recent quizzes and
 * sessions, then Add concept (a course's card adds to that course; a
 * concept's adds a related one, linked to it) and Delete. Escape (after
 * leaving a half-typed concept), the close button or a press outside closes
 * it; a press on another node opens that one instead.
 */
import React from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import { Icon } from "../Icon";
import { StatusTile } from "../graphMode/StatusTile";
import { STAGES } from "@/lib/graphMode/status";
import type { ConceptFacts } from "@/lib/graphMode/facts";
import type { GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";
import { relativeStudied } from "@/lib/quiz/relativeTime";
import { TIER_META } from "../graph/concept/conceptModel";
import { useAddConcept, useConceptActions, type ConceptHistory } from "../graph/concept/useConceptActions";
import { useFlag } from "@/context/FlagsContext";
import { graphUsesSkill, tierWord } from "@/lib/levels";
import { treeNodeActions, type TreeNodeAction } from "@/lib/treeNodeActions";
import { skillPercentOf } from "@/lib/levels";

export type ConceptCardState = "peek" | "open";

/** Where a quiz started from the card comes back to: the dashboard, with the
 *  concept's card open again. */
export function dashboardConceptHref(conceptId?: string): string {
  return conceptId ? `/dashboard?node=${encodeURIComponent(conceptId)}` : "/dashboard";
}

/** The drawn node for an id inside the graph named `scope` (a testid),
 *  looked up again whenever elements come or go: the graph mounts after its
 *  box is measured, a search can take a node away, and a reload swaps the
 *  elements. Only added and removed elements wake it, never the layout's
 *  per-frame moves (those are attributes). */
function useNodeElement(scope: string, nodeId: string): Element | null {
  const [el, setEl] = React.useState<Element | null>(null);
  React.useEffect(() => {
    const selector = `[data-testid="${scope}"] [data-testid="graph-node"][data-node-id="${nodeId.replace(/["\\]/g, "\\$&")}"]`;
    const look = () => {
      const found = document.querySelector(selector);
      setEl((prev) => (prev === found ? prev : found));
    };
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [scope, nodeId]);
  return el;
}

export function ConceptCard({
  node, state, mastery, userId, reload, onClose, history, scope = "dashboard-stage", container, navigate, sideOffset = 14,
  facts = null, returnPath = dashboardConceptHref, tools, keepClear,
}: {
  node: GraphNode;
  state: ConceptCardState;
  /** 0–1: the concept's mastery, or its course's average for a course. */
  mastery: number;
  userId: string | null | undefined;
  reload: () => Promise<unknown> | void;
  onClose: () => void;
  /** The page's quiz history and sessions (`useConceptHistory`). */
  history: ConceptHistory;
  /** The testid of the graph the node is drawn in. */
  scope?: string;
  /** Where the card is drawn (ui/Popover): the page's body by default. */
  container?: HTMLElement | null;
  /** Where a study action goes instead of the router (`useConceptActions`). */
  navigate?: (href: string) => void;
  /** The gap from the node's dot to the card (a host whose names run wider
   *  than the dot keeps the card clear of them). */
  sideOffset?: number;
  /** Status, Needed first and Unlocks (`factsReader`); null for a course. */
  facts?: ConceptFacts | null;
  /** Where a quiz from the card comes back to, on this concept. */
  returnPath?: (conceptId?: string) => string;
  /** The host's own actions, under Learn this and Quick quiz. */
  tools?: React.ReactNode;
  /** Room the card leaves at the window's edges, for a host with its own
   *  chrome there (Graph Mode's toolbar). Left out: the popover's default. */
  keepClear?: { top?: number; right?: number; bottom?: number; left?: number };
}) {
  const open = state === "open";
  const el = useNodeElement(scope, node.id);
  // Radix measures through a ref-shaped object; the dot, not the label.
  const anchorRef = React.useMemo(
    () => ({
      current: el && {
        getBoundingClientRect: () => (el.querySelector('[data-testid="graph-node-circle"]') ?? el).getBoundingClientRect(),
      },
    }),
    [el],
  );
  const actions = useConceptActions({
    userId, selected: open ? node : null, setSelected: (n) => { if (!n) onClose(); }, reload,
    source: "dashboard", returnPath, history, navigate,
  });
  const courseId = node.course_id || (node.is_subject_root ? node.id.replace(/^subject_root__/, "") : null);
  const add = useAddConcept({ userId, courseId, selected: node.is_subject_root ? null : node, reload });
  const content = React.useRef<HTMLDivElement>(null);
  // Opening takes the keyboard into the card (a peek never does). A tick
  // late: the click that opened it is still settling focus on the page.
  React.useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => content.current?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!el) return null;
  return (
    // A peek is the hover's: only the pointer leaving closes it.
    <Popover open onOpenChange={(next) => { if (!next && open) onClose(); }}>
      <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
      <PopoverContent
        ref={content}
        tabIndex={-1}
        label={node.name}
        side="right"
        align="start"
        sideOffset={sideOffset}
        alignOffset={-12}
        updatePositionStrategy="always"
        collisionPadding={keepClear}
        container={container}
        width="w-72"
        data-testid="stage-concept-card"
        data-card-state={state}
        className={cn("gap-0 p-0 overflow-hidden", !open && "pointer-events-none")}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          // The bar's search handles its own Escape (it clears and closes
          // the search); the card it opened stays.
          if ((e.target as Element | null)?.closest?.('[data-testid="stage-search"], [data-testid="graph-mode-search"]')) {
            e.preventDefault();
            return;
          }
          if (add.adding) {
            e.preventDefault();
            add.cancel();
          }
        }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        // Not a dismissal: a press on a node (the graph opens that node, the
        // one it peeks or another; Radix would otherwise close the card on
        // the same click that opened it), or focus wandering off (any click
        // on the page moves it). A press anywhere else still closes it.
        onInteractOutside={(e) => {
          const original = e.detail.originalEvent;
          const target = original.target as Element | null;
          if (original.type === "focusin" || target?.closest?.('[data-testid="graph-node"]')) e.preventDefault();
        }}
      >
        <CardHead node={node} mastery={mastery} facts={facts} open={open} onClose={onClose} />

        {/* The rest grows out of the head: rows 0fr → 1fr, the content
            fading in just behind it. Out of the tab order while closed. */}
        <div
          data-testid="stage-concept-card-more"
          className={cn(
            "grid motion-safe:[transition:grid-template-rows_var(--dur)_var(--ease-out)]",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="min-h-0 overflow-hidden" inert={!open}>
            <div
              className={cn(
                "px-4 pb-4 pt-0.5 flex flex-col gap-4 motion-safe:[transition:opacity_var(--dur)_var(--ease-out)]",
                open ? "opacity-100 motion-safe:[transition-delay:60ms]" : "opacity-0",
              )}
            >
              <CardActions node={node} actions={actions} />
              {tools}
              <CardHistory actions={actions} root={!!node.is_subject_root} />
              <CardFooter add={add} actions={actions} root={!!node.is_subject_root} canAdd={!!courseId} />
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const ACTION_ICON: Record<TreeNodeAction["key"], string> = {
  teach: "brain",
  quiz: "bolt",
  cards: "book",
  guide: "doc",
};

/** The card's study actions (`lib/treeNodeActions`, W8.2): Learn, Quiz,
 *  Cards and Guide. Teach
 *  and Quiz go through the card's own handlers, so a quiz comes back to this
 *  card; Cards and Guide follow their links. Hidden destinations (hide_tutor,
 *  hide_quiz, hide_study) are left out. */
function CardActions({ node, actions }: {
  node: GraphNode;
  actions: ReturnType<typeof useConceptActions>;
}) {
  const quizShown = useFlag("hide_quiz") !== "on";
  const studyShown = useFlag("hide_study") !== "on";
  const tutorShown = useFlag("hide_tutor") !== "on";
  const list = treeNodeActions(node, { quizShown, studyShown, tutorShown });
  const run = (a: TreeNodeAction) => {
    if (a.key === "teach") actions.onLearn(node);
    else if (a.key === "quiz") actions.onQuiz(node);
    else actions.go(a.href);
  };
  return (
    <nav
      aria-label={`Study ${node.name}`}
      data-testid="tree-node-actions"
      className={cn("grid gap-2", list.length > 2 ? "grid-cols-2" : "grid-cols-[repeat(auto-fit,minmax(0,1fr))]")}
    >
      {list.map((a) => (
        <button
          key={a.key}
          type="button"
          data-testid={`tree-node-action-${a.key}`}
          className={cn("btn btn--sm justify-center", a.primary && "btn--primary")}
          onClick={() => run(a)}
        >
          <Icon name={ACTION_ICON[a.key]} size={13} /> {a.label}
        </button>
      ))}
    </nav>
  );
}

/** The card's head, the same peeked or open: course, name, mastery, status
 *  and when it was last studied, then Needed first and Unlocks; the close
 *  button shows once open. */
function CardHead({ node, mastery, facts, open, onClose }: {
  node: GraphNode;
  mastery: number;
  facts: ConceptFacts | null;
  open: boolean;
  onClose: () => void;
}) {
  const root = !!node.is_subject_root;
  const pct = skillPercentOf(mastery);
  const stage = !root && facts ? STAGES[facts.stage] : null;
  // On a skill graph (the learning loop on) the tier reads as the ladder's level.
  const tier = root
    ? "Course"
    : stage?.name ?? (node.mastery_tier in TIER_META
      ? tierWord(node.mastery_tier as keyof typeof TIER_META, graphUsesSkill([node]))
      : node.mastery_tier);
  const studied = root ? "Average mastery" : node.last_studied_at ? `Studied ${relativeStudied(node.last_studied_at)}` : "Not studied yet";
  return (
    <div className="px-4 pt-3.5 pb-3">
      <div className="flex items-center gap-2 min-w-0 h-5 text-xs text-text-dim">
        <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: node.color }} />
        <span className="truncate flex-1">{root ? "Course" : node.subject}</span>
        <button
          type="button"
          aria-label="Close"
          tabIndex={open ? 0 : -1}
          onClick={onClose}
          className={cn(
            "-mr-1.5 w-6 h-6 grid place-items-center rounded-xs bg-transparent border-0 text-text-dim cursor-pointer hover:bg-bg-subtle hover:text-text",
            "motion-safe:[transition:opacity_var(--dur-fast)_var(--ease)]",
            open ? "opacity-100" : "opacity-0",
          )}
        >
          <Icon name="x" size={12} />
        </button>
      </div>
      <h3 className="m-0 mt-0.5 font-display text-xl leading-tight font-medium">{node.name}</h3>
      <div className="mt-2.5 flex items-center gap-2.5">
        <div className="flex-1 h-1.5 rounded-full bg-bg-soft overflow-hidden">
          <div className="h-full w-full rounded-full origin-left" style={{ background: node.color, transform: `scaleX(${mastery})` }} />
        </div>
        <span className="mono text-sm tabular-nums">{pct}%</span>
      </div>
      {stage && facts ? (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-text-dim" data-testid="stage-concept-card-status">
          <StatusTile stage={facts.stage} size={16} className="shrink-0" />
          <span className="min-w-0 truncate" title={stage.why(true)}>
            <span className="font-medium text-text">{tier}</span> · {studied}
          </span>
        </div>
      ) : (
        // No facts (graph_mode off, or a course): the line as it always was.
        <div className="mt-1.5 text-xs text-text-dim" data-testid="stage-concept-card-status">
          {tier} · {studied}
        </div>
      )}
      {!root && facts && (facts.needs > 0 || facts.unlocks > 0) && (
        <div className="mt-1 flex gap-3 text-xs" data-testid="stage-concept-card-links">
          {facts.needs > 0 && <span className="text-warn">Needed first {facts.needs}</span>}
          {facts.unlocks > 0 && <span className="text-info">Unlocks {facts.unlocks}</span>}
        </div>
      )}
    </div>
  );
}

type Actions = ReturnType<typeof useConceptActions>;

/** An open concept's recent quizzes (a course has none of its own) and its
 *  tutor sessions. */
function CardHistory({ actions, root }: { actions: Actions; root: boolean }) {
  return (
    <>
      {!root && (
        <section aria-label="Recent quizzes" data-testid="stage-concept-card-quizzes">
          <h4 className="m-0 mb-1.5 label-micro">Recent quizzes</h4>
          {actions.recentQuizzes === null ? (
            <p className="m-0 text-sm text-text-muted">Loading…</p>
          ) : actions.recentQuizzes.length === 0 ? (
            <p className="m-0 text-sm text-text-muted">None yet</p>
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col">
              {actions.recentQuizzes.map((q) => (
                <li key={q.id} data-testid={`stage-concept-card-quiz-${q.id}`} className="flex justify-between gap-2 py-1 text-sm border-b border-border last:border-b-0">
                  <span>{relativeStudied(q.when)}</span>
                  <span className="mono text-xs text-text-muted">
                    {q.score ?? "—"}/{q.total ?? "—"} · {q.delta}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {actions.sessionsForSelected.length > 0 && (
        <section aria-label="Sessions">
          <h4 className="m-0 mb-1.5 label-micro">Sessions</h4>
          <ul className="m-0 p-0 list-none flex flex-col">
            {actions.sessionsForSelected.slice(0, 3).map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => actions.onOpenSession(s.id)}
                  className="w-full flex items-center justify-between gap-2 py-1 px-0 text-left text-sm bg-transparent border-0 cursor-pointer hover:text-accent"
                >
                  <span className="capitalize">{s.mode}</span>
                  <span className="text-xs text-text-muted">
                    {s.message_count} msgs · {new Date(s.started_at).toLocaleDateString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Add concept (to the course, or a related one linked to this concept) and
 *  Delete (a concept only), or the half-typed new concept. */
function CardFooter({ add, actions, root, canAdd }: {
  add: ReturnType<typeof useAddConcept>;
  actions: Actions;
  root: boolean;
  canAdd: boolean;
}) {
  return add.adding ? (
    <form
      className="flex gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        add.submit();
      }}
    >
      <input
        data-testid="graph-add-concept-input"
        autoFocus
        aria-label={root ? "New concept" : "Related concept"}
        placeholder={root ? "New concept" : "Related concept"}
        value={add.name}
        onChange={(e) => add.setName(e.target.value)}
        className="flex-1 min-w-0 h-7 px-2 text-sm bg-bg-panel border border-border rounded-sm outline-none focus:border-border-strong"
      />
      <button type="submit" data-testid="graph-add-concept-submit" className="btn btn--sm btn--primary" disabled={!add.name.trim() || add.saving}>
        Add
      </button>
    </form>
  ) : (
    <div className="flex items-center justify-between gap-2 -mx-1">
      {canAdd ? (
        <button
          type="button"
          data-testid="graph-add-concept"
          onClick={add.open}
          className="py-1 px-1 text-xs text-text-dim bg-transparent border-0 rounded-xs cursor-pointer inline-flex items-center gap-1 hover:text-text"
        >
          <Icon name="plus" size={12} /> {root ? "Add concept" : "Add related concept"}
        </button>
      ) : <span />}
      {!root && (
        <button
          type="button"
          data-testid="stage-concept-delete"
          onClick={actions.del.trigger}
          className={cn(
            "py-1 px-1 text-xs bg-transparent border-0 rounded-xs cursor-pointer inline-flex items-center gap-1",
            actions.del.armed ? "text-err font-medium" : "text-text-muted hover:text-err",
          )}
        >
          <Icon name="trash" size={12} /> {actions.del.armed ? "Click again to delete" : "Delete"}
        </button>
      )}
    </div>
  );
}
