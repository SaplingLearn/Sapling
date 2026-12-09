"use client";
import React from "react";
import { TopBar } from "@/components/TopBar";
import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SettingsNav } from "@/components/settings/SettingsNav";
import { useUser } from "@/context/UserContext";
import { useToast } from "@/components/ToastProvider";
import { GradescopeSyncModal } from "@/components/Gradebook/GradescopeSyncModal";
import {
  getCourses,
  getGradescopeStatus,
  listGradescopeCourses,
  type GradescopeCourse,
  deleteGradescopeCredentials,
  type GradescopeStatus,
} from "@/lib/api";
import { syncMatchingGradescopeCourses } from "@/lib/gradescopeMatching";
import { humanizeError } from "@/lib/errorMessage";
import { useCalendarConnectError } from "@/lib/useCalendarConnectError";
import {
  gradescopeConnectionState,
  gradescopeModeLabel,
  gradescopeReauthShort,
} from "@/components/Gradebook/gradescopeState";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";

/**
 * Connected Accounts — settings surface for managing third-party
 * integrations Sapling syncs with. Currently lists Gradescope; future
 * providers (Canvas, Blackboard, Google Classroom) drop in as more
 * <ProviderCard /> entries.
 */
export function ConnectedAccounts() {
  const { userId, userReady, signOut } = useUser();
  const toast = useToast();
  useCalendarConnectError();

  const [status, setStatus] = React.useState<GradescopeStatus | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [connectOpen, setConnectOpen] = React.useState(false);
  const [reconnect, setReconnect] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const syncingRef = React.useRef(false);
  const [syncSummary, setSyncSummary] = React.useState("");

  // Latest-wins: the mount load and the post-dialog / post-disconnect
  // reloads can overlap, and an older answer must not repaint the card.
  const refreshSeq = React.useRef(0);
  const refresh = React.useCallback(async () => {
    if (!userId) return;
    const seq = ++refreshSeq.current;
    try {
      const s = await getGradescopeStatus(userId);
      if (seq !== refreshSeq.current) return;
      setStatus(s);
    } catch (e: unknown) {
      if (seq !== refreshSeq.current) return;
      toast.error(`Couldn't load Gradescope status: ${humanizeError(e, "Try again.")}`);
      // Unknown, not "disconnected": a failed read says nothing about the
      // connection, and Connect over saved credentials would be misleading.
      setStatus(null);
    } finally {
      if (seq === refreshSeq.current) setLoading(false);
    }
  }, [userId, toast]);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  const syncCourses = React.useCallback(async (verifiedCourses?: GradescopeCourse[]) => {
    if (!userId || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setSyncSummary("");
    try {
      const [sapling, gradescope] = await Promise.all([
        getCourses(userId),
        verifiedCourses ? Promise.resolve({ courses: verifiedCourses }) : listGradescopeCourses(userId),
      ]);
      const { synced, failed, unmatched } = await syncMatchingGradescopeCourses(userId, sapling.courses, gradescope.courses);
      setSyncSummary([
        synced > 0 ? `${plural(synced, "course")} synced.` : "No courses synced.",
        failed > 0 ? `${plural(failed, "course")} could not be synced. Try again.` : "",
        unmatched > 0 ? `${plural(unmatched, "Gradescope course")} had no unique Sapling match for the name and term.` : "",
      ].filter(Boolean).join(" "));
    } catch (error) {
      setSyncSummary(humanizeError(error, "Couldn’t sync Gradescope courses. Try again."));
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      void refresh();
    }
  }, [userId, refresh]);

  async function onDisconnect() {
    if (!userId || syncingRef.current) return;
    if (!window.confirm("Disconnect Gradescope from Sapling? Your course links are kept, so reconnecting resumes syncing.")) return;
    try {
      await deleteGradescopeCredentials(userId);
      toast.info("Gradescope disconnected.");
      await refresh();
    } catch (e: unknown) {
      toast.error(`Couldn't disconnect: ${humanizeError(e, "Try again.")}`);
    }
  }

  // Signed out: nothing here (the app routes send them to sign-in). Until the
  // user is known the card reads "Checking…", the same state as the status
  // read, so the page is never blank while it loads.
  if (userReady && !userId) return null;

  const handleSignOut = async () => {
    await signOut();
    window.location.href = "/";
  };

  return (
    <>
      <ConnectionsFrame onSignOut={handleSignOut}>
        <ProviderCard
          name="Gradescope"
          domain="gradescope.com"
          loading={loading}
          status={status}
          onConnect={() => { setReconnect(false); setConnectOpen(true); }}
          onReconnect={() => { setReconnect(true); setConnectOpen(true); }}
          onDisconnect={onDisconnect}
        />
        {status && gradescopeConnectionState(status) === "connected" && (
          <section className="mt-5 rounded-lg border border-border p-4">
            <h3 className="m-0 font-medium text-text">Gradescope courses</h3>
            <p className="text-sm text-text-dim">Upcoming assignments sync when the course name or code and term match a Sapling class.</p>
            <button type="button" className="btn" disabled={syncing} onClick={() => { void syncCourses(); }}>
              {syncing ? "Syncing…" : "Sync now"}
            </button>
            {syncSummary && <p role="status" className="mb-0 text-sm text-text-dim">{syncSummary}</p>}
          </section>
        )}
      </ConnectionsFrame>

      {userId && (
        <GradescopeSyncModal
          open={connectOpen}
          reconnect={reconnect}
          userId={userId}
          onVerified={syncCourses}
          onClose={() => {
            setConnectOpen(false);
            refresh();
          }}
        />
      )}
    </>
  );
}

const noop = () => {};

/**
 * The page before ConnectedAccounts has run (the route's loading.tsx): the
 * same frame, with the card in its "Checking…" state.
 */
export function ConnectedAccountsLoading() {
  return (
    <ConnectionsFrame onSignOut={noop}>
      <ProviderCard
        name="Gradescope"
        domain="gradescope.com"
        loading
        status={null}
        onConnect={noop}
        onReconnect={noop}
        onDisconnect={noop}
      />
    </ConnectionsFrame>
  );
}

/** The same frame as /settings (the section list beside the content), so
 *  Connected accounts reads as one more section of that page; then the
 *  page's heading and its copy, over the provider cards. */
function ConnectionsFrame({ onSignOut, children }: { onSignOut: () => void; children: React.ReactNode }) {
  return (
    <FullHeightScreen>
      <TopBar title="Settings" />
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        <SettingsNav active="connections" onSignOut={onSignOut} />
        <div className="flex-1 min-w-0 py-6 px-5 md:px-8 overflow-y-auto">
          <div className="max-w-180">
            <header className="mb-6">
              <h2 className="h-serif text-2xl m-0">Connected accounts</h2>
              <p className="text-sm text-text-dim mt-1 mb-0 max-w-160">
                Link the platforms you already use so Sapling can pull grades,
                assignments, and deadlines into one place. Credentials are
                encrypted at rest; you can disconnect anytime.
              </p>
            </header>
            {children}
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}

// Copy for the last sync attempt's failure code (routes/gradescope.py). An
// auth failure isn't listed: it surfaces as the needs-reauth state instead.
const SYNC_ERROR_COPY: Record<NonNullable<GradescopeStatus["last_sync_error"]>, string | null> = {
  auth_failed: null,
  fetch_failed: "Gradescope was unavailable",
  write_failed: "grades couldn't be saved",
  partial_write: "some grades couldn't be saved",
};

// ───────────────────────────────────────────────────────────────────────────
// ProviderCard — one row per integration. Same shape regardless of
// connection state; the trailing button(s) and status badge change.
// ───────────────────────────────────────────────────────────────────────────
function ProviderCard({
  name,
  domain,
  loading,
  status,
  onConnect,
  onReconnect,
  onDisconnect,
}: {
  name: string;
  domain: string;
  loading: boolean;
  status: GradescopeStatus | null;
  onConnect: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
}) {
  // #770: "has a credentials row" is not "connected". Rejected credentials are
  // their own state (reconnect), and a failed status read is unknown.
  const state = status ? gradescopeConnectionState(status) : null;
  const connected = state === "connected" || state === "needs_reauth"; // credentials saved
  const needsReauth = state === "needs_reauth";
  const modeLabel = status ? gradescopeModeLabel(status) : "";
  const syncProblem = state === "connected" && status?.last_sync_error
    ? SYNC_ERROR_COPY[status.last_sync_error]
    : null;
  return (
    <section
      className="py-5 px-6 bg-bg-panel border border-border rounded-md flex gap-6 items-center flex-wrap"
    >
      <div className="flex-[1_1_280px] min-w-0">
        <div
          className="flex items-baseline gap-2.5 mb-1"
        >
          <h2
            className="font-display font-medium text-2xl tracking-[-0.01em] text-text m-0"
          >
            {name}
          </h2>
          <span
            className="mono text-xs text-text-muted tracking-[-0.01em]"
          >
            {domain}
          </span>
        </div>
        <div
          className="mono text-md mb-1.5"
          style={{ color: loading
              ? "var(--text-muted)"
              : needsReauth
                ? "var(--err)"
                : connected
                  ? "var(--sap-600)"
                  : "var(--text-muted)" }}
        >
          {loading
            ? "Checking…"
            : state === null
              ? "Couldn't check status"
              : needsReauth
                ? (status ? gradescopeReauthShort(status) : "")
                : connected
                  ? `Session saved · ${modeLabel}`
                  : "Not connected"}
        </div>
        <p
          className="font-serif text-md leading-[1.55] text-text-dim m-0 max-w-130"
        >
          Syncs assignments and grades from matching courses. Connect with BU SSO + Duo
          or your Gradescope email and password.
        </p>
        {connected && status?.last_synced_at && (
          <div
            className="mono text-xs text-text-muted mt-2 tracking-[-0.01em]"
          >
            Last sync · {new Date(status.last_synced_at).toLocaleString()}
          </div>
        )}
        {syncProblem && (
          <div
            className="mono text-xs text-err mt-1 tracking-[-0.01em]"
          >
            Last attempt · {syncProblem}
            {status?.last_attempt_at ? ` · ${new Date(status.last_attempt_at).toLocaleString()}` : ""}
          </div>
        )}
      </div>

      <div className="flex gap-2.5 flex-wrap">
        {connected ? (
          <>
            <button
              type="button"
              className={cn(needsReauth ? "btn btn--primary" : "btn", "py-2 px-3.5 text-md")}
              onClick={onReconnect}
            >
              Reconnect
            </button>
            <button
              type="button"
              className="btn btn--danger py-2 px-3.5 text-md"
              onClick={onDisconnect}
            >
              Disconnect
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn--primary py-2.5 px-4 text-md"
            onClick={onConnect}
            disabled={loading}
          >
            Connect
          </button>
        )}
      </div>
    </section>
  );
}
