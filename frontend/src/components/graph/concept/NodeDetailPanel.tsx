"use client";

import React from "react";
import { Icon } from "../../Icon";
import type { GraphNode } from "@/lib/data";
import type { Session } from "@/lib/api";
import type { ConfirmHandle } from "@/lib/useConfirm";
import type { AttemptSummary } from "@/lib/quiz/types";
import { relativeStudied } from "@/lib/quiz/relativeTime";
import { deleteButtonStyle } from "../../screens/treeHelpers";
import { formatMasteryDelta } from "./conceptModel";

/** The selected node's detail panel: the desktop `<aside>` and the mobile
 *  bottom sheet render the same content. */
export function NodeDetailPanel({
  node, del, attempts, recentQuizzes, sessions, onClose, onLearn, onQuiz, onOpenSession,
}: {
  node: GraphNode;
  del: ConfirmHandle;
  attempts: AttemptSummary[] | null;
  recentQuizzes: AttemptSummary[];
  sessions: Session[];
  onClose: () => void;
  onLearn: (n: GraphNode) => void;
  onQuiz: (n: GraphNode) => void;
  onOpenSession: (sessionId: string) => void;
}) {
  return (
    <>
      {/* Course on the left, close in the top-right corner. */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-[50%] shrink-0" style={{ background: node.color }} />
          <span className="label-micro overflow-hidden text-ellipsis whitespace-nowrap">
            {node.subject}
          </span>
        </div>
        <button
          className="btn btn--ghost btn--sm shrink-0 -mr-1.5 w-7 h-7 p-0 justify-center"
          onClick={onClose}
          aria-label="Close detail panel"
        >
          <Icon name="x" size={14} />
        </button>
      </div>
      <h2 className="h-serif text-[24px] mt-1.5 mx-0 mb-3 font-medium">
        {node.name}
      </h2>
      <div className="grid grid-cols-[1fr_1fr] gap-2.5 mb-4">
        <div className="card p-3">
          <div className="label-micro">Mastery</div>
          <div className="mono text-2xl" style={{ color: node.color }}>
            {Math.round((node.mastery_score || 0) * 100)}%
          </div>
        </div>
        <div className="card p-3">
          <div className="label-micro">Tier</div>
          <div className="text-base font-medium mt-1 capitalize">
            {node.mastery_tier}
          </div>
        </div>
      </div>
      <div className="mb-3">
        <div className="label-micro mb-1.5">Last studied</div>
        <div className="text-md">
          {node.last_studied_at ? new Date(node.last_studied_at).toLocaleString() : "never"}
        </div>
      </div>
      <button className="btn btn--primary w-full" onClick={() => onLearn(node)}>
        <Icon name="brain" size={14} /> Learn this
      </button>
      <button className="btn w-full mt-2" onClick={() => onQuiz(node)}>
        <Icon name="bolt" size={14} /> Quick quiz
      </button>
      {!node.is_subject_root && (
        <button
          onClick={del.trigger}
          className="btn"
          style={deleteButtonStyle(del.armed)}
        >
          <Icon name="x" size={13} /> {del.armed ? "Click again to confirm" : "Delete concept"}
        </button>
      )}
      {!node.is_subject_root && (
        <RecentQuizzes attempts={attempts} recentQuizzes={recentQuizzes} />
      )}
      {sessions.length > 0 && (
        <div className="mt-4.5">
          <div className="label-micro mb-2">Sessions for this concept</div>
          {sessions.slice(0, 4).map(s => (
            <button
              key={s.id}
              onClick={() => onOpenSession(s.id)}
              className="flex justify-between items-center w-full py-2 px-2.5 bg-bg-panel border border-border rounded-sm mb-1.5 text-left"
            >
              <div className="text-sm min-w-0 overflow-hidden">
                <div className="font-medium capitalize">{s.mode}</div>
                <div className="text-2xs text-text-muted">
                  {s.message_count} msgs · {new Date(s.started_at).toLocaleDateString()}
                </div>
              </div>
              <Icon name="chev" size={12} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** The node panel's "Recent quizzes" block. `attempts === null` is "not
 *  fetched yet", never "none". */
function RecentQuizzes({
  attempts, recentQuizzes,
}: {
  attempts: AttemptSummary[] | null;
  recentQuizzes: AttemptSummary[];
}) {
  return (
    <div data-testid="tree-node-recent-quizzes" className="mt-4.5">
      <div className="label-micro mb-2">Recent quizzes</div>
      {attempts === null ? (
        <div className="text-sm text-text-muted">Loading…</div>
      ) : recentQuizzes.length === 0 ? (
        // No second CTA here on purpose: "Quick quiz" is a few pixels up
        // and is the action this empty state would ask for.
        <div className="text-sm text-text-muted">No quizzes yet</div>
      ) : (
        recentQuizzes.map(a => (
          <div
            key={a.quiz_id}
            data-testid={`tree-node-recent-quiz-${a.quiz_id}`}
            className="flex justify-between items-center gap-2 py-2 px-2.5 bg-bg-panel border border-border rounded-sm mb-1.5"
          >
            {/* Not a link: there is no finished-attempt review endpoint —
                `GET /attempts/{id}` answers `resumable: false, questions: []`
                for a completed row (gap G5). A row that navigated nowhere
                would be a broken promise. */}
            <span className="text-sm">
              {relativeStudied(a.completed_at || a.created_at)}
            </span>
            <span className="mono text-xs text-text-muted">
              {a.score ?? "—"}/{a.total ?? "—"} · {formatMasteryDelta(a.mastery_delta)} mastery
            </span>
          </div>
        ))
      )}
    </div>
  );
}
