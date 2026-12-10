"use client";
/**
 * One file's upload as a five-segment bar: read, sort, find concepts, link to
 * the tree, save (`lib/upload/stages`).
 *
 * The server sends steps, not a percentage, so each step moves the bar in two
 * beats: a quick jump to where the step starts, then a slow creep towards
 * where it ends. The bar never passes a step the server has not reported, and
 * never moves backwards (a queued upload taken back inline starts its steps
 * again).
 */
import React from "react";

import { UPLOAD_STAGES, doingFor, progressFor, segmentFill } from "@/lib/upload/stages";
import { cn } from "@/lib/cn";

import styles from "./UploadStageBar.module.css";

/** The jump to a new step's start. */
const JUMP_MS = 320;

export type StageBarStatus = "uploading" | "done" | "error";

export interface UploadStageBarProps {
  status: StageBarStatus;
  /** The server's latest step; ignored once the file is done. */
  step?: string;
  className?: string;
  testid?: string;
}

interface Position { value: number; ms: number }

/** Where the bar stands, and how long it takes to get there. */
function useBarPosition(status: StageBarStatus, step: string | undefined) {
  // The step the bar is on. A step that would move it backwards is not taken,
  // except `starting`, which is a fresh attempt.
  const [accepted, setAccepted] = React.useState(step);
  if (status === "uploading" && step !== accepted
    && (step === "starting" || progressFor(step).from >= progressFor(accepted).from)) {
    setAccepted(step);
  }

  const info = progressFor(accepted);
  const [pos, setPos] = React.useState<Position>({ value: info.from, ms: 0 });

  React.useEffect(() => {
    if (status === "done") {
      setPos({ value: 1, ms: JUMP_MS });
      return;
    }
    // A failed file stays where it stopped.
    if (status === "error") return;
    setPos({ value: info.from, ms: JUMP_MS });
    const creep = setTimeout(() => setPos({ value: info.to, ms: info.creepMs }), JUMP_MS);
    return () => clearTimeout(creep);
  }, [status, info.from, info.to, info.creepMs]);

  return { pos, step: accepted };
}

export function UploadStageBar({ status, step: latestStep, className, testid }: UploadStageBarProps) {
  const { pos, step } = useBarPosition(status, latestStep);
  const stageNow = status === "done" ? UPLOAD_STAGES.length - 1 : progressFor(step).stage;

  return (
    <div
      role="progressbar"
      aria-label="Upload progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pos.value * 100)}
      aria-valuetext={status === "done" ? "Done" : status === "error" ? "Failed" : doingFor(step)}
      data-status={status}
      data-stage={UPLOAD_STAGES[stageNow].id}
      data-testid={testid}
      className={cn(styles.bar, className)}
    >
      {UPLOAD_STAGES.map((stage, i) => (
        <span key={stage.id} className={styles.segment}>
          <span
            className={cn(styles.fill, status === "uploading" && i === stageNow && styles.live)}
            style={{
              transform: `scaleX(${segmentFill(stage, pos.value)})`,
              transitionDuration: `${pos.ms}ms`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
