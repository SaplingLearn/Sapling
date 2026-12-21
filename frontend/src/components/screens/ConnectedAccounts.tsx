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
  listGradescopeLinks,
  type GradescopeCourse,
  deleteGradescopeCredentials,
  type GradescopeStatus,
} from "@/lib/api";
import { syncMatchingGradescopeCourses } from "@/lib/gradescopeMatching";
import { humanizeError } from "@/lib/errorMessage";
import { useCalendarConnectError } from "@/lib/useCalendarConnectError";
import { gradescopeConnectionState } from "@/components/Gradebook/gradescopeState";
import { plural } from "@/lib/plural";
import { now } from "@/lib/testMode";
import { useCardOpen } from "@/components/connections/ConnectionCard";
import { GradescopeCard, type LinkedCourse } from "@/components/connections/GradescopeCard";
import { GoogleCalendarSection } from "@/components/connections/GoogleCalendarCard";
import { ago } from "@/components/mcp/format";
import { useFlag } from "@/context/FlagsContext";
import { ClaudeSection, MCP_FLAG } from "@/components/mcp/ClaudeSection";

/**
 * Connected Accounts: the settings page for the accounts Sapling works with.
 * Each is one shared ConnectionCard (components/connections): Claude (flag
 * `mcp_connect`), then Gradescope and Google Calendar under "Course tools".
 */
export function ConnectedAccounts() {
  const { userId, userReady, signOut } = useUser();
  const toast = useToast();
  const claudeOn = useFlag(MCP_FLAG) === "on";
  useCalendarConnectError();

  const [status, setStatus] = React.useState<GradescopeStatus | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [connectOpen, setConnectOpen] = React.useState(false);
  const [reconnect, setReconnect] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const syncingRef = React.useRef(false);
  const [syncSummary, setSyncSummary] = React.useState("");
  const [linked, setLinked] = React.useState<LinkedCourse[] | null>(null);
  const [gsOpen, setGsOpen] = useCardOpen(userId, "gradescope");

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

  // Linked courses: the student's courses and which have a Gradescope link,
  // read again after every status read (a sync can add links).
  const gsConnected = status ? gradescopeConnectionState(status) === "connected" : false;
  const lastSynced = status?.last_synced_at ?? null;
  React.useEffect(() => {
    if (!userId || !gsConnected) return;
    let cancelled = false;
    Promise.all([getCourses(userId), listGradescopeLinks(userId)]).then(
      ([sapling, links]) => {
        if (cancelled) return;
        const ids = new Set((links?.links ?? []).map((l) => l.sapling_course_id));
        const seen = new Map<string, LinkedCourse>();
        for (const c of sapling?.courses ?? []) {
          if (seen.has(c.course_id)) continue;
          seen.set(c.course_id, {
            id: c.course_id,
            label: `${c.course_code} · ${c.nickname || c.course_name}`,
            color: c.color || "var(--sap-400)",
            linked: ids.has(c.course_id),
          });
        }
        setLinked([...seen.values()]);
      },
      () => {
        if (!cancelled) setLinked(null); // the list is extra: no list, no error
      },
    );
    return () => {
      cancelled = true;
    };
  }, [userId, gsConnected, lastSynced]);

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
      <ConnectionsFrame onSignOut={handleSignOut} withAssistants={claudeOn}>
        {userId && <ClaudeSection userId={userId} />}
        <CourseTools>
          <GradescopeCard
            loading={loading}
            status={status}
            linked={linked}
            syncing={syncing}
            syncSummary={syncSummary}
            syncedAgo={status?.last_synced_at ? ago(status.last_synced_at, now()) : null}
            open={gsOpen}
            onToggleOpen={() => setGsOpen(!gsOpen)}
            onConnect={() => { setReconnect(false); setConnectOpen(true); }}
            onReconnect={() => { setReconnect(true); setConnectOpen(true); }}
            onDisconnect={onDisconnect}
            onSync={() => { void syncCourses(); }}
          />
          {userId && <GoogleCalendarSection userId={userId} />}
        </CourseTools>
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
      <CourseTools>
        <GradescopeCard
          loading
          status={null}
          linked={null}
          syncing={false}
          syncSummary=""
          syncedAgo={null}
          open
          onToggleOpen={noop}
          onConnect={noop}
          onReconnect={noop}
          onDisconnect={noop}
          onSync={noop}
        />
      </CourseTools>
    </ConnectionsFrame>
  );
}

/** Gradescope and Google Calendar, under their own heading. */
function CourseTools({ children }: { children: React.ReactNode }) {
  return (
    <section aria-labelledby="course-tools-heading" className="flex flex-col gap-3">
      <h3 id="course-tools-heading" className="h-serif m-0 text-xl">
        Course tools
      </h3>
      {children}
    </section>
  );
}

/** The same frame as /settings (the section list beside the content), so
 *  Connected accounts reads as one more section of that page; then the
 *  page's heading and its copy, over the provider cards. */
function ConnectionsFrame({
  onSignOut,
  withAssistants = false,
  children,
}: {
  onSignOut: () => void;
  /** Claude is offered here too (flag `mcp_connect`): the intro names assistants. */
  withAssistants?: boolean;
  children: React.ReactNode;
}) {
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
                {withAssistants
                  ? "Apps Sapling syncs with, and assistants that can work with your courses."
                  : "Link the platforms you already use so Sapling can pull grades, assignments, and deadlines into one place. Credentials are encrypted at rest; you can disconnect anytime."}
              </p>
            </header>
            {children}
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}
