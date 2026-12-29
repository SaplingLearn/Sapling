"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SaplingWordmark } from "@/components/SaplingWordmark";
import type { LocalSeedStatus } from "@/lib/api";
import type { SeedSource } from "@/lib/types";
import { SeedProgress } from "./SeedProgress";
import { SeedResultPanel } from "./SeedResultPanel";
import { SeedSourceCard } from "./SeedSourceCard";
import { useNow } from "./useElapsed";

/** What the hold screen shows: the backend's state, plus "ready" once the
 *  page has re-read the account and is about to move on. */
export type HoldPhase = "pending" | "seeding" | "failed" | "ready";

export interface HoldFailure {
  error: string;
  detail: string | null;
  attempt: number | null;
  /** Epoch ms of the backend's next automatic retry; null none, undefined unknown. */
  retryAt: number | null | undefined;
}

export interface LocalSeedHoldProps {
  phase: HoldPhase;
  status: LocalSeedStatus | null;
  /** The source being written, when the sources list could be read. */
  source: SeedSource | null;
  /** The signed-in account's name. */
  accountName: string;
  /** The last failure; kept through a retry so the way out stays put. */
  failure: HoldFailure | null;
  retrying: boolean;
  /** A note under the failure ("A run is already going"). */
  retryNote: string | null;
  /** Ready moves on to the dashboard by itself (off under reduced motion). */
  autoContinue?: boolean;
  onRetry: () => void;
  onContinue: () => void;
  onDashboard: () => void;
}

const TITLES: Record<HoldPhase, string> = {
  pending: "Setting up your sample data",
  seeding: "Setting up your sample data",
  failed: "Your sample data couldn't be set up",
  ready: "Your sample data is ready",
};

function retryLine(failure: HoldFailure, now: number): string {
  const attempt = failure.attempt ? `Attempt ${failure.attempt}` : null;
  let next: string;
  if (failure.retryAt === undefined) next = "Retrying in the background";
  else if (failure.retryAt === null) next = "No automatic retry is scheduled";
  else {
    const s = now === 0 ? null : Math.max(0, Math.ceil((failure.retryAt - now) / 1000));
    next = s === null ? "Next automatic retry soon" : s === 0 ? "Retrying now" : `Next automatic retry in ${s} s`;
  }
  return [attempt, next].filter(Boolean).join(" · ");
}

function ContinueButton({ onContinue, variant = "secondary" }: { onContinue: () => void; variant?: "secondary" | "ghost" }) {
  return (
    <Button variant={variant} data-testid="setup-continue" onClick={onContinue}>
      Continue without sample data
    </Button>
  );
}

const focusOnMount = (el: HTMLElement | null) => { el?.focus(); };

function Body(p: LocalSeedHoldProps & { now: number }) {
  if (p.phase === "ready") {
    return (
      <SeedResultPanel
        // Its own key: a failed run that recovers between polls mounts a new
        // panel (and so takes focus) instead of reusing the failure's.
        key="ready"
        tone="success"
        testid="setup-ready"
        autoFocus
        heading="Added to your account"
        sections={p.status?.result ? [{ label: "Added", counts: p.status.result.created, testid: "setup-ready-added" }] : []}
        actions={
          <Button variant="primary" data-testid="setup-dashboard" onClick={p.onDashboard}>
            Go to dashboard
          </Button>
        }
      >
        {p.autoContinue !== false && <p className="text-sm text-text-dim m-0">Opening your dashboard…</p>}
      </SeedResultPanel>
    );
  }
  if (p.phase === "failed" && p.failure) {
    return (
      <SeedResultPanel
        key="failed"
        tone="error"
        testid="setup-failed"
        messageTestid="setup-error"
        heading="What went wrong"
        message={p.failure.error}
        detail={p.failure.detail}
        meta={retryLine(p.failure, p.now)}
        actions={
          <>
            <ContinueButton onContinue={p.onContinue} />
            <Button variant="primary" data-testid="setup-retry" disabled={p.retrying} onClick={p.onRetry}>
              {p.retrying ? "Starting…" : "Retry now"}
            </Button>
          </>
        }
      >
        {p.retryNote && <p role="status" className="text-sm text-text m-0">{p.retryNote}</p>}
        <p className="text-sm text-text-dim m-0">
          This page moves on by itself if a retry works. Without sample data you set the account up by hand in
          onboarding.
        </p>
      </SeedResultPanel>
    );
  }
  const seeding = p.phase === "seeding";
  return (
    <div className="grid gap-3">
      {p.failure && (
        // Retry now took its own button away: focus lands on what replaced it.
        <div ref={focusOnMount} tabIndex={-1} data-testid="setup-retrying-frame" className="rounded-md border border-border overflow-hidden">
          <InlineBanner tone="neutral" testid="setup-retrying" actions={<ContinueButton onContinue={p.onContinue} variant="ghost" />}>
            The last attempt failed. This is a retry.
          </InlineBanner>
        </div>
      )}
      <SeedProgress
        testid="setup-progress"
        state={seeding ? "running" : "waiting"}
        stage={p.status?.stage ?? null}
        startedAt={p.status?.started_at ?? null}
      />
      {!seeding && (
        <p className="text-sm text-text-dim m-0">The local backend starts the copy a moment after sign-in.</p>
      )}
    </div>
  );
}

/**
 * The local hold screen's frame and states (app/setting-up/page.tsx runs the
 * polling): the wordmark, what is happening and to which account, the source
 * being written (SeedSourceCard), then the stages (SeedProgress), a brief
 * Ready with what was added, or the failure with Retry now and a way on.
 */
export function LocalSeedHold(p: LocalSeedHoldProps) {
  const now = useNow(p.phase === "failed" && typeof p.failure?.retryAt === "number");
  return (
    <div data-testid="setup-gate" data-phase={p.phase} className="min-h-screen bg-bg text-text flex flex-col">
      <header className="px-5 pt-5 md:px-8 md:pt-7">
        <SaplingWordmark width={92} />
      </header>
      <main className="flex-1 flex justify-center px-5 py-8 md:py-12">
        <div className="w-full max-w-xl grid gap-5 content-start">
          <div className="grid gap-1.5">
            <p className="text-sm font-semibold text-text-dim m-0">Local development</p>
            <h1 className="h-serif text-4xl m-0">{TITLES[p.phase]}</h1>
            <p className="text-md text-text-dim m-0">
              {p.accountName ? <>For <strong className="text-text">{p.accountName}</strong>. </> : null}
              Your local stack fills a new account with a sample semester, so every screen has something in it.
            </p>
          </div>
          {p.source && (
            <section aria-labelledby="setup-source-h" className="grid gap-1.5">
              <h2 id="setup-source-h" className="text-sm font-semibold text-text-dim m-0">
                {p.phase === "ready" ? "Added" : "Adding"}
              </h2>
              <SeedSourceCard source={p.source} compact testid="setup-source" />
            </section>
          )}
          <Body {...p} now={now} />
        </div>
      </main>
    </div>
  );
}
