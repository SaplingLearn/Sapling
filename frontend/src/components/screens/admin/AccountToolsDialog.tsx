"use client";
import React from "react";
import Dialog from "../../Dialog";
import { useToast } from "../../ToastProvider";
import { RetryAlert } from "@/components/RetryAlert";
import { EnvBanner } from "@/components/seed/EnvBanner";
import { extractErrorDetail, humanizeError } from "@/lib/errorMessage";
import {
  adminAccountsMeta, adminAccountSummary, adminCopyPreview,
  adminSeedAccount, adminWipeAccount, adminCopyAccount,
} from "@/lib/api";
import type { AdminAccountsMeta, AdminUserListItem } from "@/lib/types";
import {
  accountHandles, canConfirmReview, copyOutcome, isCopyBlocked, keepOrFirst, metaView, outcomeToast,
  seedOutcome, seedSources, wipeOutcome,
  type Action, type Outcome, type ReviewData, type ReviewState,
} from "./accountToolsModel";
import { AccountToolsActions } from "./AccountToolsActions";
import { AccountToolsReview } from "./AccountToolsReview";
import { AccountToolsFailure, AccountToolsResult, AccountToolsRunning } from "./AccountToolsRun";

/**
 * Admin → Users → "Account tools": seed an account with sample data, wipe its
 * study data, or copy it to/from the other environment (spec:
 * docs/superpowers/specs/2026-11-08-admin-account-tools-design.md; the seed
 * pieces are the shared components of docs/design/seed-unification.md).
 *
 * Three steps, all in the dialog:
 *   1. the action list (AccountToolsActions) never runs anything;
 *   2. the review (AccountToolsReview) reads what the account holds now and
 *      says, in seedSummary's words and counts, what is about to be deleted
 *      and what replaces it (the source card, with what it will write); the
 *      admin types the account's email (its id for an undecryptable row) and
 *      presses the one button that acts ("Delete 313 items and seed Biology");
 *   3. the run (AccountToolsRunning): the seed's stages with elapsed time,
 *      then the result by area (AccountToolsResult) and "Done". A failure is
 *      shown above the re-read review with the confirm DISARMED, so one more
 *      click can't re-run a destructive action.
 * The environment being written leads steps 1 and 2 (EnvBanner).
 */

/** The raw failure for "Show details": status and the server's own words. */
function rawDetail(err: unknown): string | null {
  const { detail, status } = extractErrorDetail(err);
  const raw = detail ?? (err instanceof Error ? err.message : null);
  if (!raw && status === undefined) return null;
  return [status !== undefined ? `HTTP ${status}` : null, raw].filter(Boolean).join(" · ");
}

function MetaHeader({ meta, metaError, onRetry }: {
  meta: AdminAccountsMeta | null;
  metaError: string | null;
  onRetry: () => void;
}) {
  if (meta) return <EnvBanner env={meta.env} testid="admin-account-env" badgeTestid="admin-account-env-badge" className="mb-5" />;
  if (metaError) {
    return (
      <div data-testid="admin-account-meta-error" className="mb-4">
        <RetryAlert message={metaError} onRetry={onRetry} testid="admin-account-meta-retry" />
      </div>
    );
  }
  return (
    <p data-testid="admin-account-meta-loading" role="status" className="m-0 mb-4 text-text-dim text-md">
      Loading environment…
    </p>
  );
}

type Run = { action: Action; startedAt: number; token: number };

export function AccountToolsDialog({ user, onClose }: {
  user: AdminUserListItem | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [meta, setMeta] = React.useState<AdminAccountsMeta | null>(null);
  const [metaError, setMetaError] = React.useState<string | null>(null);
  const [sourceKey, setSourceKey] = React.useState("");
  const [reviewing, setReviewing] = React.useState<Action | null>(null);
  const [review, setReview] = React.useState<ReviewState | null>(null);
  const [confirmText, setConfirmText] = React.useState("");
  const [run, setRun] = React.useState<Run | null>(null);
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const confirmRef = React.useRef<HTMLInputElement>(null);
  const backRef = React.useRef<HTMLButtonElement>(null);
  // Bumped on every review load and on Back: a stale response is dropped.
  const reviewReq = React.useRef(0);
  // Bumped when the dialog closes or opens another account: a run that ends
  // after that is reported by toast, not into a dialog that moved on.
  const session = React.useRef(0);
  const userId = user?.id ?? null;

  const loadMeta = React.useCallback(async (signal: { stale: boolean }) => {
    setMetaError(null);
    try {
      const m = await adminAccountsMeta();
      if (signal.stale) return;
      setMeta(m);
      setSourceKey((cur) => keepOrFirst(m, cur));
    } catch (err) {
      if (signal.stale) return;
      setMetaError(humanizeError(err, "Couldn't load account tools. Try again."));
    }
  }, []);

  // Fresh state per opened account: no review, confirm, run, result or
  // chosen source carries over to the next row, and meta is re-read (the
  // peer can go up or down between opens).
  // Unmounted mid-run (in-app navigation): the run's end is a toast, like a
  // run whose account was switched, since no dialog is left to show it.
  React.useEffect(() => () => { session.current += 1; }, []);

  React.useEffect(() => {
    session.current += 1;
    if (!userId) return;
    reviewReq.current += 1;
    setReviewing(null);
    setReview(null);
    setConfirmText("");
    setRun(null);
    setOutcome(null);
    setSourceKey("");
    setMeta(null);
    const signal = { stale: false };
    void loadMeta(signal);
    return () => { signal.stale = true; };
  }, [userId, loadMeta]);

  const loadReview = React.useCallback(async (action: Action) => {
    if (!userId) return;
    const req = ++reviewReq.current;
    setReview({ status: "loading" });
    try {
      const data: ReviewData =
        action === "seed" || action === "wipe"
          ? { kind: "local", summary: await adminAccountSummary(userId) }
          : { kind: "copy", preview: await adminCopyPreview(userId, action) };
      if (reviewReq.current !== req) return;
      setReview({ status: "ready", data });
    } catch (err) {
      if (reviewReq.current !== req) return;
      setReview({ status: "error", message: humanizeError(err, "Couldn't read what this account holds. Try again.") });
    }
  }, [userId]);

  const blocked = isCopyBlocked(review);

  // Land on the confirm input once there's something to confirm (Back when
  // the copy is blocked), unless a failure panel just took focus.
  React.useEffect(() => {
    if (review?.status !== "ready" || outcome?.kind === "error") return;
    (blocked ? backRef.current : confirmRef.current)?.focus();
  }, [review, blocked, outcome]);

  if (!user) return null;

  const { target, targetIsEmail, who, unreadable } = accountHandles(user);
  const armed = confirmText.trim().toLowerCase() === target.toLowerCase();
  const busy = run !== null;
  const sources = seedSources(meta);
  const { selectedSource, peer, env } = metaView(meta, sourceKey);
  const sourceLabel = selectedSource?.label ?? sourceKey;

  const openReview = (action: Action) => {
    if (!meta || busy) return;
    setReviewing(action);
    setConfirmText("");
    setOutcome(null);
    void loadReview(action);
  };

  const back = () => {
    if (busy) return;
    reviewReq.current += 1;
    setReviewing(null);
    setReview(null);
    setConfirmText("");
    setOutcome(null);
  };

  const ready = review?.status === "ready" ? review.data : null;
  const canConfirm = canConfirmReview({ ready, armed, busy, blocked, meta });

  const perform = async (action: Action): Promise<Outcome> => {
    if (action === "seed") {
      const r = await adminSeedAccount(user.id, sourceKey);
      const label = sources.find((m) => m.key === (r.source ?? r.major))?.label ?? sourceLabel;
      return seedOutcome(who, label, r);
    }
    if (action === "wipe") return wipeOutcome(who, (await adminWipeAccount(user.id)).wiped);
    const r = await adminCopyAccount(user.id, action);
    return copyOutcome(who, action, r.peer_env, r.counts);
  };

  const start = async () => {
    const action = reviewing;
    if (!action || !canConfirm) return;
    const token = session.current;
    setOutcome(null);
    setRun({ action, startedAt: Date.now(), token });
    try {
      const o = await perform(action);
      if (session.current !== token) {
        if (o.kind === "success") toast.success(outcomeToast(o));
        return;
      }
      setOutcome(o);
    } catch (err) {
      const message = humanizeError(err, "That didn't go through. Try again.");
      if (session.current !== token) {
        toast.error(`${who}: ${message}`);
        return;
      }
      setOutcome({ kind: "error", action, message, detail: rawDetail(err) });
      // Disarm: a destructive action never re-runs on one more click.
      setConfirmText("");
      // A failure can land after a partial wipe: re-read so the review shows
      // what is actually there now.
      void loadReview(action);
    } finally {
      if (session.current === token) setRun(null);
    }
  };

  const runTitle = (action: Action) =>
    action === "seed" ? `Seeding ${sourceLabel}` : action === "wipe" ? "Wiping study data" : `Copying ${action === "push" ? "to" : "from"} ${peer ?? "peer"}`;

  const body = () => {
    if (run) return <AccountToolsRunning action={run.action} startedAt={run.startedAt} title={runTitle(run.action)} />;
    if (outcome?.kind === "success") return <AccountToolsResult outcome={outcome} onDone={onClose} />;
    if (reviewing && meta) {
      return (
        <AccountToolsReview
          action={reviewing}
          review={review}
          env={env}
          peer={peer}
          source={selectedSource}
          sourceLabel={sourceLabel}
          target={target}
          targetIsEmail={targetIsEmail}
          confirmText={confirmText}
          onConfirmText={setConfirmText}
          armed={armed}
          canConfirm={canConfirm}
          blocked={blocked}
          onRetryReview={() => void loadReview(reviewing)}
          onBack={back}
          onRun={() => void start()}
          confirmRef={confirmRef}
          backRef={backRef}
          notice={outcome?.kind === "error" ? <AccountToolsFailure outcome={outcome} /> : null}
        />
      );
    }
    return (
      <>
        <MetaHeader meta={meta} metaError={metaError} onRetry={() => void loadMeta({ stale: false })} />
        <AccountToolsActions
          meta={meta}
          sources={sources}
          sourceKey={sourceKey}
          onSource={setSourceKey}
          selectedSource={selectedSource}
          peer={peer}
          canOpen={meta !== null && !busy}
          onOpen={openReview}
          onClose={onClose}
        />
      </>
    );
  };

  return (
    <Dialog open onClose={onClose} size="lg" title={`Account tools: ${who}`}>
      <div data-testid="admin-account-tools" aria-busy={busy}>
        {unreadable && (
          <p data-testid="admin-account-id" className="-mt-3 mb-4 font-code text-sm text-text-dim [overflow-wrap:anywhere]">
            {user.id}
          </p>
        )}
        {body()}
      </div>
    </Dialog>
  );
}
