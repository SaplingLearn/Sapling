"use client";
import type { LoopLearnerState } from "@/lib/api";

/** The current concept's belief as a state hook only (data-* for the E2E
 *  lanes and tests, docs/frontend-testids.md): the redesign removed the
 *  visible learner chip, which restated the concept and its band. */
export function LearnerStateHook({ learner }: { learner: LoopLearnerState | undefined }) {
  return (
    <span hidden data-testid="loop-learner-state" data-node-id={learner?.node_id ?? ""}
      data-p-known={learner ? String(learner.p_known) : ""} data-band={learner?.band ?? ""} />
  );
}
