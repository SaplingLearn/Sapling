"use client";

import React from "react";
import Link from "next/link";
import {
  getGradescopeStatus,
  listGradescopeLinks,
  syncGradescopeCourse,
  type GradescopeLink,
  type GradescopeSyncResult,
} from "@/lib/api/gradescope";
import { humanizeError } from "@/lib/errorMessage";
import { gradescopeConnectionState, needsGradescopeSignIn } from "./gradescopeState";

const SYNC_INTERVAL = 15 * 60 * 1000;
const CHECK_INTERVAL = 60 * 1000;

type Connection =
  | { kind: "loading" | "unavailable" | "disconnected" | "unlinked" }
  | { kind: "linked"; link: GradescopeLink };

/** The landing page's recording of the gradebook (landing-v5 Grades card):
 *  the course is linked to `link` from the start, a press syncs through
 *  `sync`, and a sync is stamped `now`. Nothing is read from the network or
 *  read from or written to this device, and no link prefetches. Unset in
 *  the app. */
export type GradescopeRecording = {
  link: GradescopeLink;
  sync: () => Promise<GradescopeSyncResult>;
  now: Date;
};

type Props = {
  userId: string;
  courseId: string;
  semester: string | undefined;
  onSynced: () => void;
  recording?: GradescopeRecording;
};

export function CourseGradescope({ userId, courseId, semester, onSynced, recording }: Props) {
  const preferenceKey = `sapling.gradescope.auto:${JSON.stringify([userId, courseId, semester])}`;
  const [connection, setConnection] = React.useState<Connection>(
    recording ? { kind: "linked", link: recording.link } : { kind: "loading" },
  );
  const recorded = recording !== undefined;
  const [auto, setAuto] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const attemptedAt = React.useRef(0);
  const running = React.useRef(false);
  const active = React.useRef(false);
  const linked = connection.kind === "linked" ? connection.link : null;
  const syncedAt = linked?.last_synced_at ?? null;

  React.useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  React.useEffect(() => {
    if (recorded) return;
    let cancelled = false;
    try { setAuto(localStorage.getItem(preferenceKey) === "on"); }
    catch { setAuto(false); }

    async function load() {
      try {
        const status = await getGradescopeStatus(userId);
        if (cancelled) return;
        if (gradescopeConnectionState(status) !== "connected") {
          setConnection({ kind: "disconnected" });
          return;
        }
        const { links } = await listGradescopeLinks(userId, semester);
        if (cancelled) return;
        const matching = links.filter(link => link.sapling_course_id === courseId);
        setConnection(matching.length === 1 ? { kind: "linked", link: matching[0] } : { kind: "unlinked" });
      } catch {
        if (!cancelled) setConnection({ kind: "unavailable" });
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [userId, courseId, semester, preferenceKey, recorded]);

  const sync = React.useCallback(async () => {
    if (!linked || running.current) return;
    running.current = true;
    attemptedAt.current = Date.now();
    setBusy(true);
    setMessage("");
    try {
      const result = await (recording ? recording.sync() : syncGradescopeCourse(userId, courseId, semester));
      if (!active.current) return;
      if (result.failed) {
        setMessage("Some Gradescope assignments couldn’t be synced.");
      } else {
        setConnection({ kind: "linked", link: { ...linked, last_synced_at: (recording?.now ?? new Date()).toISOString() } });
        setMessage("Gradescope synced.");
      }
      if (result.inserted || result.updated) onSynced();
    } catch (error) {
      if (!active.current) return;
      if (needsGradescopeSignIn(error)) setConnection({ kind: "disconnected" });
      setMessage(humanizeError(error, "Couldn’t sync this course."));
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }, [linked, userId, courseId, semester, onSynced, recording]);

  React.useEffect(() => {
    if (!auto || !linked) return;
    function check() {
      const lastSync = syncedAt ? Date.parse(syncedAt) || 0 : 0;
      if (document.visibilityState === "visible"
        && Date.now() - Math.max(lastSync, attemptedAt.current) >= SYNC_INTERVAL) {
        void sync();
      }
    }
    check();
    const timer = window.setInterval(check, CHECK_INTERVAL);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [auto, linked, syncedAt, sync]);

  function toggle() {
    const next = !auto;
    if (recorded) {
      setAuto(next);
      return;
    }
    try {
      localStorage.setItem(preferenceKey, next ? "on" : "off");
      setAuto(next);
    } catch {
      setMessage("This browser couldn’t save your sync preference.");
    }
  }

  if (connection.kind === "loading") return null;
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      {linked ? (
        <>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => { void sync(); }}>
            {busy ? "Syncing…" : "Sync Gradescope"}
          </button>
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-dim">
            {syncedAt && <time dateTime={syncedAt}>Synced {new Date(syncedAt).toLocaleString()}</time>}
            <Link href="/settings/connections" prefetch={recorded ? false : undefined}>Settings</Link>
          </div>
          <label className="flex items-center gap-2 text-sm text-text-dim">
            <input type="checkbox" role="switch" checked={auto} onChange={toggle} />
            Sync automatically while this course is open
          </label>
        </>
      ) : (
        <>
          <Link href="/settings/connections" prefetch={recorded ? false : undefined} className="btn btn--sm no-underline">
            {connection.kind === "disconnected" ? "Set up Gradescope sync" : "Gradescope settings"}
          </Link>
          {connection.kind === "unlinked" && <span className="text-xs text-text-muted">No matching Gradescope course.</span>}
          {connection.kind === "unavailable" && <span className="text-xs text-text-muted">Couldn’t check the connection.</span>}
        </>
      )}
      {message && <span role="status" className="text-xs text-text-dim">{message}</span>}
    </div>
  );
}
