"use client";
import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, MotionGlobalConfig } from "framer-motion";
import { IS_TEST_MODE } from "@/lib/testMode";

// Deterministic DOM for browser tests (#383): framer-motion's own test
// seam jumps every animation straight to its final keyframe. No-op in
// production builds (flag inlined to false at build time). Same gate as
// Study.tsx / HowItWorks.tsx — the flag is module-side-effect scoped, so
// every framer-motion consumer must set it for direct-navigation runs.
if (IS_TEST_MODE) MotionGlobalConfig.skipAnimations = true;
import { TopBar } from "../TopBar";
import { DocumentUploadModal } from "../DocumentUploadModal";
import { CalendarAgendaSkeleton } from "../Skeleton";
import { useToast } from "../ToastProvider";
import { useConfirm } from "@/lib/useConfirm";
import { useUser } from "@/context/UserContext";
import {
  getAllAssignments,
  getCourses,
  getCalendarStatus,
  disconnectCalendar,
  syncCalendar,
  calendarAuthUrl,
  importGoogleEvents,
  type Assignment,
  type EnrolledCourse,
  type GoogleEvent,
} from "@/lib/api";
import { now } from "@/lib/testMode";
import { humanizeError } from "@/lib/errorMessage";
import { CALENDAR_ERROR_PARAM, calendarConnectError } from "@/lib/calendarConnect";
import { CalendarV2 } from "../calendar/v2/CalendarV2";
import { GOOGLE_EVENTS_DAYS, GoogleEventsModal } from "../calendar/GoogleEventsModal";

/** A syllabus's assignments land after the upload returns; reload once more after this. */
const SYLLABUS_RELOAD_DELAY_MS = 1500;

function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The calendar's host: it loads the student's dated work, their courses and
 * the Google Calendar connection, owns the syllabus upload and the Google
 * events dialog, and hands all of it to the page (calendar/v2/CalendarV2.tsx:
 * Agenda, Month, Week and Semester). While the first load is in flight it
 * shows a skeleton; a failed first load shows a banner with a retry.
 */
/**
 * One CSV cell. Text a spreadsheet would run as a formula (it starts with
 * `=`, `+`, `-`, `@`, a tab or a carriage return) gets a leading apostrophe,
 * so it opens as the text the student typed (OWASP, CSV injection).
 */
function csvCell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

export function Calendar() {
  const router = useRouter();
  const search = useSearchParams();
  const toast = useToast();
  const { userId, userReady } = useUser();

  const [assignments, setAssignments] = React.useState<Assignment[]>([]);
  const [courses, setCourses] = React.useState<EnrolledCourse[]>([]);
  const [googleConnected, setGoogleConnected] = React.useState(false);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [googleEvents, setGoogleEvents] = React.useState<GoogleEvent[] | null>(null);
  const [importingGoogle, setImportingGoogle] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // True once a load has succeeded — gates HOW a later failure surfaces.
  // `load` doubles as the background reload (the page's onReload after an
  // edit, the OAuth-reconnect effect, upload onComplete), and a reload failure
  // must never blank an already-populated calendar behind the full-page
  // banner (PR #463 review; same `error && !data` gating as the Gradebook
  // screen's ErrorBanner).
  const hasLoadedRef = React.useRef(false);

  const load = React.useCallback(async () => {
    if (!userId) return;
    try {
      const [a, c, s] = await Promise.all([
        getAllAssignments(userId),
        getCourses(userId),
        // A failed status read is "unknown", not "disconnected": a refresh
        // keeps the last answer (a first load stays at the default, off).
        getCalendarStatus(userId).catch(() => null),
      ]);
      setAssignments(a.assignments || []);
      setCourses(c.courses || []);
      if (s) setGoogleConnected(Boolean(s.connected));
      setLoadError(null);
      hasLoadedRef.current = true;
    } catch (err) {
      // Surface the failure (#185) — a swallowed error here renders a
      // normal-looking empty calendar, indistinguishable from an empty
      // account. Initial load → full-page banner (there is nothing else to
      // show); background reload → toast, keeping the loaded view intact.
      console.error("calendar load failed", err);
      const message = humanizeError(err, "Check your connection and try again.");
      if (hasLoadedRef.current) {
        toast.error(`Couldn't refresh the calendar. ${message}`);
      } else {
        setLoadError(message);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, toast]);

  const retryLoad = React.useCallback(() => {
    setLoading(true);
    void load();
  }, [load]);

  React.useEffect(() => {
    if (userReady && userId) load();
  }, [userReady, userId, load]);

  // Clear ?connected=true after OAuth success.
  React.useEffect(() => {
    if (search.get("connected") === "true") {
      toast.success("Google Calendar connected");
      setGoogleConnected(true);
      const next = new URLSearchParams(search.toString());
      next.delete("connected");
      const qs = next.toString();
      router.replace(qs ? `/calendar?${qs}` : "/calendar");
      void load();
    }
  }, [search, router, toast, load]);

  // The consent flow came back without access (started here or from
  // onboarding's Connect step): say why, then clear the code.
  React.useEffect(() => {
    const code = search.get(CALENDAR_ERROR_PARAM);
    if (!code) return;
    toast.error(calendarConnectError(code));
    const next = new URLSearchParams(search.toString());
    next.delete(CALENDAR_ERROR_PARAM);
    const qs = next.toString();
    router.replace(qs ? `/calendar?${qs}` : "/calendar");
  }, [search, router, toast]);

  const connect = () => {
    if (!userId) return;
    window.location.href = calendarAuthUrl(userId);
  };

  const doSync = async () => {
    try {
      const res = await syncCalendar(userId);
      toast.success(`Synced ${res.synced_count} event${res.synced_count === 1 ? "" : "s"} to Google.`);
      // Each item sent now carries its Google event id: reload so the
      // calendar's Google card counts it.
      await load();
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't sync your calendar. Try again."));
    }
  };

  const doImport = async () => {
    setImportingGoogle(true);
    try {
      const res = await importGoogleEvents(userId, GOOGLE_EVENTS_DAYS);
      setGoogleEvents(res.events || []);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't import those events."));
    } finally {
      setImportingGoogle(false);
    }
  };

  const doDisconnect = async () => {
    try {
      await disconnectCalendar(userId);
      setGoogleConnected(false);
      toast.success("Google Calendar disconnected.");
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't disconnect that calendar."));
    }
  };
  const disconnectConfirm = useConfirm(doDisconnect);

  const exportCsv = () => {
    const ids = assignments;
    if (ids.length === 0) {
      toast.warn("Nothing to export.");
      return;
    }
    const rows = [
      ["Title", "Course", "Type", "Due Date", "Notes"],
      ...ids.map(a => [a.title, a.course_code || a.course_name || "", a.assignment_type || "", a.due_date || "", a.notes || ""]),
    ];
    const csv = rows.map(r => r.map(cell => csvCell(String(cell))).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `assignments-${dateKey(new Date(now()))}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${ids.length} row${ids.length === 1 ? "" : "s"}.`);
  };

  return (
    <div>
      {loading ? (
        <>
          <TopBar title="Calendar" />
          <CalendarAgendaSkeleton />
        </>
      ) : loadError ? (
        <>
          <TopBar title="Calendar" />
          <LoadErrorBanner message={loadError} onRetry={retryLoad} />
        </>
      ) : (
        <CalendarV2 assignments={assignments} courses={courses} now={new Date(now())} googleConnected={googleConnected}
          importingGoogle={importingGoogle} disconnectArmed={disconnectConfirm.armed} onImportSyllabus={() => setUploadOpen(true)}
          onConnectGoogle={connect} onSyncGoogle={doSync} onViewGoogleEvents={doImport} onDisconnectGoogle={disconnectConfirm.trigger}
          onExportCsv={exportCsv} onReload={() => void load()} />
      )}

      <DocumentUploadModal
        open={uploadOpen}
        userId={userId}
        courses={courses}
        onClose={() => setUploadOpen(false)}
        onComplete={async (items) => {
          const hasSyllabus = items.some(it => it.category === "syllabus");
          await load();
          if (hasSyllabus) {
            setTimeout(load, SYLLABUS_RELOAD_DELAY_MS);
            toast.success("Syllabus processed — new assignments added.");
          }
        }}
      />

      {/* The dialog animates out (GoogleEventsModal's exit), so it stays
          mounted under AnimatePresence until that finishes. */}
      <AnimatePresence>
        {googleEvents !== null && (
          <GoogleEventsModal
            key="google-events"
            events={googleEvents}
            onClose={() => setGoogleEvents(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Load-failure state distinct from a legitimately empty calendar (#185).
// Mirrors the Gradebook course ErrorBanner: what went wrong + a retry.
function LoadErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="py-5 px-8">
      <div
        role="alert"
        data-testid="calendar-load-error"
        className="py-5 px-6 rounded-md bg-err-soft border border-[color-mix(in_oklab,_var(--err)_20%,_transparent)] flex gap-4 items-center justify-between flex-wrap"
      >
        <div>
          <div className="font-semibold text-err mb-1">
            We couldn&apos;t load your calendar.
          </div>
          <div className="text-md text-text-dim">{message}</div>
        </div>
        <button
          type="button"
          className="btn btn--primary py-2 px-4"
          data-testid="calendar-load-retry"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
