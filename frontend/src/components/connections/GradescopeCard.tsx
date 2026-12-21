"use client";
import React from "react";
import { Button, StatusDot } from "@/components/ui";
import type { GradescopeStatus } from "@/lib/api";
import {
  gradescopeConnectionState,
  gradescopeModeLabel,
  gradescopeReauthShort,
} from "@/components/Gradebook/gradescopeState";
import { ConnectionCard, ConnectionDetails, ConnectionFooter } from "./ConnectionCard";

export const GRADESCOPE_ABILITIES = [
  { title: "Imports your grades", body: "Scores land in the right category in your gradebook" },
  { title: "Adds due dates", body: "Assignments show up in your deadlines" },
  { title: "Matches your courses", body: "Each Gradescope course links to its Sapling course" },
] as const;

/** A Sapling course in the Linked courses list. */
export type LinkedCourse = { id: string; label: string; color: string; linked: boolean };

// Copy for the last sync attempt's failure code (routes/gradescope.py). An
// auth failure isn't listed: it surfaces as the needs-reauth state instead.
const SYNC_ERROR_COPY: Record<NonNullable<GradescopeStatus["last_sync_error"]>, string | null> = {
  auth_failed: null,
  fetch_failed: "Gradescope was unavailable",
  write_failed: "grades couldn't be saved",
  partial_write: "some grades couldn't be saved",
};

/**
 * Gradescope on /settings/connections, in the shared connection card. The
 * header says the connection's state (#770: saved credentials are not
 * "connected"; rejected ones need a reconnect; a failed read is unknown).
 * Presentational: ConnectedAccounts owns the reads, the sync modal and the
 * sync itself.
 */
export function GradescopeCard({
  loading,
  status,
  linked,
  syncing,
  syncSummary,
  syncedAgo,
  open,
  onToggleOpen,
  onConnect,
  onReconnect,
  onDisconnect,
  onSync,
}: {
  loading: boolean;
  status: GradescopeStatus | null;
  /** The student's courses and whether each is linked; null while unknown. */
  linked: LinkedCourse[] | null;
  syncing: boolean;
  syncSummary: string;
  /** When it last synced, already worded ("2 hr ago"), or null. */
  syncedAgo: string | null;
  open: boolean;
  onToggleOpen: () => void;
  onConnect: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
  onSync: () => void;
}) {
  const state = status ? gradescopeConnectionState(status) : null;
  const connected = state === "connected";
  const needsReauth = state === "needs_reauth";
  const syncProblem = connected && status?.last_sync_error ? SYNC_ERROR_COPY[status.last_sync_error] : null;

  const syncButton = (
    <Button size="sm" disabled={syncing} onClick={onSync} data-testid="gradescope-sync">
      {syncing ? "Syncing…" : "Sync now"}
    </Button>
  );
  const connectButton = (
    <Button variant="primary" size="sm" onClick={onConnect} disabled={loading} data-testid="gradescope-connect">
      Connect
    </Button>
  );
  const reconnectButton = (
    <Button variant={needsReauth ? "primary" : "secondary"} size="sm" onClick={onReconnect} data-testid="gradescope-reconnect">
      Reconnect
    </Button>
  );
  const quickAction = connected ? syncButton : needsReauth ? reconnectButton : connectButton;
  const passwordSession = status?.connected_via === "password";

  return (
    <ConnectionCard
      idBase="gradescope"
      testid="gradescope-card"
      name="Gradescope"
      headingLevel={4}
      status={statusChip(loading, state, Boolean(syncProblem))}
      meta={loading ? null : statusMeta(status, state, syncedAgo)}
      quickAction={quickAction}
      open={open}
      onToggleOpen={onToggleOpen}
    >
      <ConnectionDetails
        blurb="Brings your grades and due dates in from Gradescope, so your gradebook stays current without typing scores in."
        items={GRADESCOPE_ABILITIES}
        side={connected && linked && linked.length > 0 ? <LinkedCourses courses={linked} /> : undefined}
      />
      <SyncLines problem={syncProblem} attemptAt={status?.last_attempt_at ?? null} summary={syncSummary} />
      <ConnectionFooter
        note={
          passwordSession
            ? "Signed in with your Gradescope email. Sapling never keeps your password."
            : "Signed in with your BU account. Your BU password is never saved."
        }
      >
        {connected && syncButton}
        {(connected || needsReauth) && reconnectButton}
        {connected || needsReauth ? (
          <Button variant="danger" size="sm" onClick={onDisconnect} data-testid="gradescope-disconnect">
            Disconnect
          </Button>
        ) : (
          connectButton
        )}
      </ConnectionFooter>
    </ConnectionCard>
  );
}

function SyncLines({ problem, attemptAt, summary }: { problem: string | null; attemptAt: string | null; summary: string }) {
  if (!problem && !summary) return null;
  return (
    <div className="px-8 pb-4 flex flex-col gap-1">
      {problem && (
        <p className="m-0 text-sm text-err" data-testid="gradescope-sync-problem">
          Last attempt · {problem}
          {attemptAt ? ` · ${new Date(attemptAt).toLocaleString()}` : ""}
        </p>
      )}
      {summary && (
        <p role="status" className="m-0 text-sm text-text-dim" data-testid="gradescope-sync-summary">
          {summary}
        </p>
      )}
    </div>
  );
}

function statusChip(loading: boolean, state: ReturnType<typeof gradescopeConnectionState> | null, syncFailed: boolean) {
  if (loading) return { label: "Checking…", tone: "off" as const };
  if (state === null) return { label: "Couldn't check status", tone: "attention" as const };
  if (state === "needs_reauth") return { label: "Sign in again", tone: "attention" as const };
  if (state === "connected") return syncFailed ? { label: "Sync failed", tone: "attention" as const } : { label: "Connected", tone: "ok" as const };
  return { label: "Not connected", tone: "off" as const };
}

function statusMeta(
  status: GradescopeStatus | null,
  state: ReturnType<typeof gradescopeConnectionState> | null,
  syncedAgo: string | null,
): React.ReactNode {
  if (!status) return null;
  if (state === "needs_reauth") return <span className="text-err">{gradescopeReauthShort(status)}</span>;
  if (state !== "connected") return null;
  return (
    <>
      <span>Session saved · {gradescopeModeLabel(status)}</span>
      {syncedAgo && <span> · Synced {syncedAgo}</span>}
    </>
  );
}

function LinkedCourses({ courses }: { courses: LinkedCourse[] }) {
  return (
    <div data-testid="gradescope-linked-courses">
      <h5 className="m-0 mb-1 text-sm font-semibold text-text-muted">Linked courses</h5>
      <ul className="list-none m-0 p-0">
        {courses.map((c) => (
          <li key={c.id} className="flex items-center gap-2.5 py-2.25 border-b border-border">
            <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ background: c.color }} />
            <span className="flex-1 text-md text-text">{c.label}</span>
            <StatusDot tone={c.linked ? "ok" : "off"} size="sm">
              {c.linked ? "Linked" : "Not linked"}
            </StatusDot>
          </li>
        ))}
      </ul>
    </div>
  );
}
