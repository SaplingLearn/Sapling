"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/ui/field";
import { RetryAlert } from "@/components/RetryAlert";
import { EnvBanner, isProduction } from "@/components/seed/EnvBanner";
import { SeedSourceCard } from "@/components/seed/SeedSourceCard";
import { summaryParts, summarySize } from "@/components/seed/seedSummary";
import { cn } from "@/lib/cn";
import type { AdminAccountSummary, SeedSource } from "@/lib/types";
import type { Action, ReviewData, ReviewState } from "./accountToolsModel";

const H4 = "text-md font-semibold text-text m-0 mb-1.5";

function CourseList({ courses, testid, label }: {
  courses: { code: string; name: string }[];
  testid: string;
  label: string;
}) {
  if (courses.length === 0) return null;
  return (
    <ul data-testid={testid} aria-label={label} className="list-none p-0 mt-2 mx-0 mb-0 grid gap-1 text-sm">
      {courses.map((c, i) => (
        <li key={`${c.code}-${i}`} className="text-text-dim">
          <span className="font-medium text-text">{c.code}</span>
          {c.name ? <> · {c.name}</> : null}
        </li>
      ))}
    </ul>
  );
}

/** One environment's holdings, in seedSummary's words, and its course codes. */
function SummaryBlock({ testid, title, summary, danger, emptyText, missing }: {
  testid: string;
  title: React.ReactNode;
  summary: AdminAccountSummary;
  /** Red frame: this block is what gets deleted on production. */
  danger?: boolean;
  emptyText: string;
  /** Shown instead of the counts when the account doesn't exist there. */
  missing?: React.ReactNode;
}) {
  const parts = summaryParts(summary);
  return (
    <section
      data-testid={testid}
      className={cn("border rounded-md py-3 px-3.5 grow shrink basis-60 min-w-0", danger ? "border-err bg-err-soft" : "border-border bg-bg-panel")}
    >
      <h4 className={H4}>{title}</h4>
      {!summary.exists && missing ? (
        missing
      ) : summary.empty || parts.length === 0 ? (
        <p data-testid={`${testid}-empty`} className="text-text-dim text-md leading-[1.5] m-0">{emptyText}</p>
      ) : (
        <>
          <p data-testid={`${testid}-counts`} className="text-md leading-[1.5] m-0 text-text">{parts.join(", ")}</p>
          <CourseList courses={summary.courses} testid={`${testid}-courses`} label="Current courses" />
        </>
      )}
    </section>
  );
}

function CopyBody({ data }: { data: Extract<ReviewData, { kind: "copy" }> }) {
  const { source, destination } = data.preview;
  const missingNote = (side: "source" | "destination") => {
    const where = side === "source" ? source.env : destination.env;
    return (
      <p data-testid="admin-account-review-missing" role="alert" className="text-md leading-[1.5] m-0 text-err font-semibold">
        {side === "destination"
          ? `This account hasn't signed in on ${where} yet, so the copy would fail. Have them sign in on ${where} once, then try again.`
          : `This account hasn't signed in on ${where} yet, so there's nothing to copy from it.`}
      </p>
    );
  };
  return (
    <div className="flex gap-3 flex-wrap">
      <SummaryBlock
        testid="admin-account-review-destination"
        title={<><span className="font-sans">{destination.env.toUpperCase()}</span> currently has (will be deleted):</>}
        summary={destination.summary}
        danger={isProduction(destination.env) && !destination.summary.empty}
        emptyText={`Nothing yet on ${destination.env} — nothing will be deleted.`}
        missing={missingNote("destination")}
      />
      <SummaryBlock
        testid="admin-account-review-source"
        title={<>Replaced with, from <span className="font-sans">{source.env.toUpperCase()}</span>:</>}
        summary={source.summary}
        emptyText={`${source.env} has no study data for this account — ${destination.env} will be left empty.`}
        missing={missingNote("source")}
      />
    </div>
  );
}

function ReviewBody({ action, data, env, source }: { action: Action; data: ReviewData; env: string; source: SeedSource | null }) {
  if (data.kind === "copy") return <CopyBody data={data} />;
  const s = data.summary;
  return (
    <div className="grid gap-3">
      <SummaryBlock
        testid="admin-account-review-delete"
        title={<>Will delete from <span className="font-sans">{env.toUpperCase()}</span>:</>}
        summary={s}
        danger={isProduction(env) && !s.empty}
        emptyText="This account has no study data yet — nothing will be deleted."
      />
      {action === "seed" && source && (
        <section data-testid="admin-account-review-add" aria-label="Will add">
          <h4 className={H4}>Will add:</h4>
          <SeedSourceCard source={source} testid="admin-account-review-add-card" coursesTestid="admin-account-review-add-courses" />
        </section>
      )}
      {action === "wipe" && (
        <p data-testid="admin-account-review-kept" className="m-0 text-text-dim leading-[1.5] text-sm">
          <strong className="text-text">Kept:</strong> the account, profile, settings, roles, and social (rooms,
          friends). Streak and level reset.
        </p>
      )}
    </div>
  );
}

/** The final button's words: the action and its size ("Delete 313 items and seed Biology"). */
export function confirmLabel(action: Action, data: ReviewData, sourceLabel: string): string {
  if (data.kind === "local") {
    const size = summarySize(data.summary);
    if (action === "seed") return size ? `Delete ${size} and seed ${sourceLabel}` : `Seed ${sourceLabel}`;
    return size ? `Wipe ${size}` : "Wipe data";
  }
  const { source, destination } = data.preview;
  const size = summarySize(destination.summary);
  return size
    ? `Overwrite ${destination.env}'s ${size} with ${source.env}'s data`
    : `Overwrite ${destination.env} with ${source.env}'s data`;
}

export function reviewTitle(action: Action, sourceLabel: string, peer: string | null): string {
  if (action === "seed") return `Review: seed ${sourceLabel}`;
  if (action === "wipe") return "Review: wipe study data";
  return action === "push" ? `Review: copy to ${peer ?? "peer"}` : `Review: copy from ${peer ?? "peer"}`;
}

export interface AccountToolsReviewProps {
  action: Action;
  review: ReviewState | null;
  env: string;
  peer: string | null;
  source: SeedSource | null;
  sourceLabel: string;
  target: string;
  targetIsEmail: boolean;
  confirmText: string;
  onConfirmText: (v: string) => void;
  armed: boolean;
  canConfirm: boolean;
  blocked: boolean;
  onRetryReview: () => void;
  onBack: () => void;
  onRun: () => void;
  confirmRef: React.RefObject<HTMLInputElement | null>;
  backRef: React.RefObject<HTMLButtonElement | null>;
  /** A failed run's panel, above the review. */
  notice?: React.ReactNode;
}

/**
 * Step 2: what this action deletes and what replaces it, with real counts,
 * then the type-to-confirm and the one button that acts. On a phone the
 * action comes first and full width, above Back.
 */
export function AccountToolsReview({ confirmRef, backRef, ...p }: AccountToolsReviewProps) {
  const confirmId = React.useId();
  const written = p.action === "push" ? p.peer ?? "peer" : p.env;
  const ready = p.review?.status === "ready" ? p.review.data : null;
  return (
    <div data-testid="admin-account-review" data-action={p.action} className="grid gap-4">
      <EnvBanner
        env={written}
        testid="admin-account-review-target"
        badgeTestid="admin-account-review-target-badge"
        label="Writes to"
        message={
          isProduction(written)
            ? "Production. Live student data will be deleted and can't be restored."
            : `This deletes data on ${written}. It can't be undone.`
        }
      />
      <h3 className="text-xl font-semibold text-text m-0">{reviewTitle(p.action, p.sourceLabel, p.peer)}</h3>
      {p.notice}

      {p.review?.status === "error" ? (
        <div data-testid="admin-account-review-error">
          <RetryAlert message={p.review.message} onRetry={p.onRetryReview} testid="admin-account-review-retry" />
        </div>
      ) : ready ? (
        <ReviewBody action={p.action} data={ready} env={p.env} source={p.source} />
      ) : (
        <p data-testid="admin-account-review-loading" role="status" className="m-0 text-text-dim text-md">
          Counting what this account holds…
        </p>
      )}

      {ready && !p.blocked && (
        <label htmlFor={confirmId} className="block">
          <span className="block text-sm font-semibold text-text mb-1">
            Type {p.targetIsEmail ? "the account's email" : "the account's user id"}{" "}
            <span className="font-code font-normal [overflow-wrap:anywhere]">{p.target}</span> to confirm
          </span>
          <input
            id={confirmId}
            ref={confirmRef}
            data-testid="admin-account-confirm-input"
            value={p.confirmText}
            onChange={(e) => p.onConfirmText(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${confirmId}-hint`}
            className={fieldClass}
          />
          <span id={`${confirmId}-hint`} className="block mt-1 text-sm text-text-muted">
            {p.armed ? "Confirmed. The button below runs it." : "Not case-sensitive."}
          </span>
        </label>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button ref={backRef} data-testid="admin-account-review-back" onClick={p.onBack}>
          Back
        </Button>
        {ready && (
          <Button
            variant="danger"
            data-testid="admin-account-review-confirm"
            disabled={!p.canConfirm}
            onClick={p.onRun}
          >
            {confirmLabel(p.action, ready, p.sourceLabel)}
          </Button>
        )}
      </div>
    </div>
  );
}
