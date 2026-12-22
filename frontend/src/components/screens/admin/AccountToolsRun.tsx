"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import { SeedProgress, Spinner } from "@/components/seed/SeedProgress";
import { SeedResultPanel } from "@/components/seed/SeedResultPanel";
import { optimisticStage, formatElapsed } from "@/components/seed/seedStages";
import { useElapsed } from "@/components/seed/useElapsed";
import type { Action, Outcome } from "./accountToolsModel";

/**
 * A run in progress. A seed walks the shared stages on a typical run's
 * timetable (the cloud seed is one request that reports only at the end), so
 * the current stage reads "In progress" with the real elapsed time and never
 * a percentage; a wipe or a copy has no stages, only the busy line and the
 * time. Either way the dialog stays open and can be closed: the server
 * finishes the run regardless, and a toast reports it then.
 */
export function AccountToolsRunning({ action, startedAt, title }: { action: Action; startedAt: number; title: string }) {
  const elapsed = useElapsed(startedAt, true);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  // The button that started the run is gone: focus moves to what replaced it.
  React.useEffect(() => { headingRef.current?.focus(); }, []);
  return (
    <div data-testid="admin-account-running" data-action={action} className="grid gap-3">
      <h3 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-text m-0">{title}</h3>
      {action === "seed" ? (
        <SeedProgress state="running" stage={optimisticStage(elapsed)} startedAt={startedAt} estimated testid="admin-account-progress" />
      ) : (
        <div aria-busy="true" className="flex items-center justify-between gap-3 rounded-md border border-border bg-bg-panel py-3 px-3.5">
          <span role="status" className="inline-flex items-center gap-2 text-md font-medium text-text">
            <Spinner />
            {action === "wipe" ? "Wiping study data" : "Copying the account"}
          </span>
          <span className="text-sm text-text-muted [font-variant-numeric:tabular-nums]">{formatElapsed(elapsed)} elapsed</span>
        </div>
      )}
      <p className="text-sm text-text-dim m-0">
        You can close this window: the run finishes on the server, and you&apos;ll get a notice when it&apos;s done.
      </p>
    </div>
  );
}

/** A finished run's counts, in the dialog, until the admin is done with them. */
export function AccountToolsResult({ outcome, onDone }: { outcome: Extract<Outcome, { kind: "success" }>; onDone: () => void }) {
  return (
    <SeedResultPanel
      tone="success"
      testid="admin-account-result"
      autoFocus
      heading={outcome.heading}
      sections={outcome.sections}
      actions={
        <Button variant="primary" data-testid="admin-account-result-done" onClick={onDone}>
          Done
        </Button>
      }
    />
  );
}

/** A failed run, above the re-read review. The confirm is disarmed: re-typing is the way to run it again. */
export function AccountToolsFailure({ outcome }: { outcome: Extract<Outcome, { kind: "error" }> }) {
  const what = outcome.action === "seed" ? "Seeding" : outcome.action === "wipe" ? "The wipe" : "The copy";
  return (
    <SeedResultPanel
      tone="error"
      testid="admin-account-run-error"
      messageTestid="admin-account-run-error-message"
      autoFocus
      heading={`${what} didn't finish`}
      message={outcome.message}
      detail={outcome.detail}
      meta="Below is what the account holds now. Type the confirmation again to retry."
    />
  );
}
