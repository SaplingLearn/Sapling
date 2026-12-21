"use client";
import React from "react";
import { Button } from "@/components/ui";
import { useFlag } from "@/context/FlagsContext";
import { useToast } from "@/components/ToastProvider";
import { getCourses } from "@/lib/api";
import { humanizeError, statusOf } from "@/lib/errorMessage";
import {
  disconnectMcp,
  getMcpConnection,
  updateMcpConnection,
  type McpConnectionState,
  type McpScopeKey,
} from "@/lib/mcpApi";
import { now } from "@/lib/testMode";
import { useCardOpen } from "@/components/connections/ConnectionCard";
import { ClaudeConnectCard, type CopyState } from "./ClaudeConnectCard";
import { ClaudeActivity, ClaudeConnectedBanner, ClaudeConnectedCard } from "./ClaudeConnectedCard";
import { CoursePickerDialog, DisconnectDialog, type PickerCourse } from "./ClaudeDialogs";

export const MCP_FLAG = "mcp_connect";

/** A connection this new gets the "Claude is connected" banner, once. */
const FRESH_MS = 24 * 60 * 60 * 1000;
const BANNER_SEEN_PREFIX = "sapling.mcp.connectedSeen:";
type Load =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  /** The backend has no MCP routes (flag off there, or not deployed): nothing to show. */
  | { kind: "absent" }
  | { kind: "ready"; data: McpConnectionState };

/**
 * The Claude section of Settings > Connected accounts (Trov #168): hidden
 * entirely while `mcp_connect` is off. Owns the connection read, the
 * optimistic switch writes (each rolls back on its own failure), the course
 * picker and Disconnect.
 */
export function ClaudeSection({ userId }: { userId: string }) {
  const on = useFlag(MCP_FLAG) === "on";
  if (!on || !userId) return null;
  return <ClaudeSectionBody userId={userId} />;
}

function ClaudeSectionBody({ userId }: { userId: string }) {
  const toast = useToast();
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [copyState, setCopyState] = React.useState<CopyState>("idle");
  const [showSteps, setShowSteps] = React.useState(false);
  const [banner, setBanner] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [savingCourses, setSavingCourses] = React.useState(false);
  const [disconnectOpen, setDisconnectOpen] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [disconnectError, setDisconnectError] = React.useState<string | null>(null);
  const [courses, setCourses] = React.useState<PickerCourse[]>([]);
  // Disconnect removes its own button: focus moves to Connect, which replaces it.
  const connectRef = React.useRef<HTMLButtonElement>(null);
  const [focusConnect, setFocusConnect] = React.useState(false);
  // A switch's write still in flight: its value wins over any answer that
  // lands meanwhile, so two quick flips never flicker back.
  const pending = React.useRef(new Map<McpScopeKey, boolean>());
  const seq = React.useRef(0);

  const applyServer = React.useCallback((data: McpConnectionState) => {
    if (data.connection && pending.current.size) {
      const scopes = { ...data.connection.scopes };
      for (const [k, v] of pending.current) scopes[k] = v;
      data = { ...data, connection: { ...data.connection, scopes } };
    }
    setLoad({ kind: "ready", data });
  }, []);

  const refresh = React.useCallback(async () => {
    const mine = ++seq.current;
    try {
      const data = await getMcpConnection();
      if (mine === seq.current) applyServer(data);
    } catch (e) {
      if (mine !== seq.current) return;
      if (statusOf(e) === 404) setLoad({ kind: "absent" });
      else setLoad({ kind: "error", message: humanizeError(e, "Try again.") });
    }
  }, [applyServer]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const connected = load.kind === "ready" && load.data.connected && load.data.connection !== null;
  const connection = load.kind === "ready" ? load.data.connection : null;
  const [open, setOpen] = useCardOpen(userId, connected ? "claude:connected" : "claude:not_connected");

  // Connecting happens in Claude, in another tab: coming back re-reads, so the
  // page turns to Connected without a reload.
  React.useEffect(() => {
    if (connected) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [connected, refresh]);

  // The banner, once per connection, on the first visit after it was made.
  const connectionId = connection?.id ?? null;
  const createdAt = connection?.created_at ?? null;
  React.useEffect(() => {
    if (!connectionId || !createdAt) return;
    if (now() - new Date(createdAt).getTime() > FRESH_MS) return;
    const key = BANNER_SEEN_PREFIX + connectionId;
    try {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, "1");
    } catch {
      // Storage blocked: show it this visit anyway.
    }
    setBanner(true);
  }, [connectionId, createdAt]);

  // Course codes for the Courses row and the picker.
  React.useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    getCourses(userId)
      .then((res) => {
        if (cancelled) return;
        const seen = new Map<string, PickerCourse>();
        for (const c of res.courses ?? []) {
          if (!seen.has(c.course_id)) {
            seen.set(c.course_id, { id: c.course_id, code: c.course_code, name: c.nickname || c.course_name });
          }
        }
        setCourses([...seen.values()]);
      })
      .catch(() => {
        // The row falls back to a count; the picker shows no courses.
      });
    return () => {
      cancelled = true;
    };
  }, [connected, userId]);

  React.useEffect(() => {
    if (!focusConnect || !connectRef.current) return;
    connectRef.current.focus();
    setFocusConnect(false);
  }, [focusConnect, load]);

  // PATCH answers 404 once Claude is no longer connected (disconnected
  // elsewhere, or replaced), and 422 for a course or switch it refuses.
  const writeFailed = (e: unknown, what: string) => {
    const status = statusOf(e);
    if (status === 404) {
      toast.error("Claude isn't connected anymore. Connect it again to change this.");
      setPickerOpen(false);
      void refresh();
    } else if (status === 422) {
      toast.error(`${what}: ${humanizeError(e, "Sapling didn't accept it.")}`);
    } else {
      toast.error(`${what}: ${humanizeError(e, "Try again.")}`);
    }
  };

  const onToggle = async (key: McpScopeKey, next: boolean) => {
    if (load.kind !== "ready" || !load.data.connection) return;
    const before = load.data.connection.scopes[key];
    pending.current.set(key, next);
    setLoad({
      kind: "ready",
      data: { ...load.data, connection: { ...load.data.connection, scopes: { ...load.data.connection.scopes, [key]: next } } },
    });
    seq.current++; // a read already in flight must not repaint over this write
    try {
      const data = await updateMcpConnection({ scopes: { [key]: next } });
      if (pending.current.get(key) === next) pending.current.delete(key);
      applyServer(data);
    } catch (e) {
      if (pending.current.get(key) !== next) return; // a later flip owns the switch now
      pending.current.delete(key);
      setLoad((cur) =>
        cur.kind === "ready" && cur.data.connection
          ? { ...cur, data: { ...cur.data, connection: { ...cur.data.connection, scopes: { ...cur.data.connection.scopes, [key]: before } } } }
          : cur,
      );
      writeFailed(e, "Couldn't save that change");
    }
  };

  const onSaveCourses = async (courseIds: string[] | null) => {
    setSavingCourses(true);
    seq.current++;
    try {
      applyServer(await updateMcpConnection({ course_ids: courseIds }));
      setPickerOpen(false);
    } catch (e) {
      writeFailed(e, "Couldn't save your courses");
    } finally {
      setSavingCourses(false);
    }
  };

  const onConfirmDisconnect = async () => {
    setDisconnecting(true);
    setDisconnectError(null);
    try {
      await disconnectMcp();
      setDisconnectOpen(false);
      setBanner(false);
      setLoad((cur) => (cur.kind === "ready" ? { ...cur, data: { ...cur.data, connected: false, connection: null } } : cur));
      toast.info("Claude disconnected.");
      setFocusConnect(true);
      void refresh();
    } catch (e) {
      setDisconnectError(`Couldn't disconnect: ${humanizeError(e, "Try again.")}`);
    } finally {
      setDisconnecting(false);
    }
  };

  const onCopy = async (andShowSteps: boolean) => {
    if (andShowSteps) setShowSteps(true);
    if (load.kind !== "ready") return;
    try {
      await navigator.clipboard.writeText(load.data.server_url);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  if (load.kind === "absent") return null;

  return (
    <div className="flex flex-col gap-6 mb-8">
      {load.kind === "loading" && <StatusCard testid="mcp-loading">Checking your Claude connection…</StatusCard>}
      {load.kind === "error" && (
        <StatusCard testid="mcp-error" role="alert">
          Couldn&apos;t load your Claude connection. {load.message}
          <Button size="sm" className="ml-3" onClick={() => void refresh()} data-testid="mcp-retry">
            Try again
          </Button>
        </StatusCard>
      )}
      {load.kind === "ready" && !connected && (
        <ClaudeConnectCard
          serverUrl={load.data.server_url}
          open={open}
          onToggleOpen={() => setOpen(!open)}
          onConnect={() => {
            // The header's Connect (collapsed) opens the card, and its own
            // button goes: focus moves to the card's Connect.
            if (!open) {
              setOpen(true);
              setFocusConnect(true);
            }
            void onCopy(true);
          }}
          onCopy={() => void onCopy(false)}
          copyState={copyState}
          showSteps={showSteps}
          onToggleSteps={() => setShowSteps((s) => !s)}
          connectRef={connectRef}
        />
      )}
      {load.kind === "ready" && connected && connection && (
        <>
          {banner && <ClaudeConnectedBanner />}
          <ClaudeConnectedCard
            connection={connection}
            coursesLabel={coursesLabel(connection.course_ids, courses)}
            open={open}
            onToggleOpen={() => setOpen(!open)}
            nowMs={now()}
            onToggle={(k, v) => void onToggle(k, v)}
            onChooseCourses={() => setPickerOpen(true)}
            onDisconnect={() => {
              setDisconnectError(null);
              setDisconnectOpen(true);
            }}
          />
          <ClaudeActivity activity={load.data.activity} weekCounts={load.data.week_counts} nowMs={now()} />
          {pickerOpen && (
            <CoursePickerDialog
              open
              courses={courses}
              value={connection.course_ids}
              saving={savingCourses}
              onSave={(ids) => void onSaveCourses(ids)}
              onClose={() => setPickerOpen(false)}
            />
          )}
          <DisconnectDialog
            open={disconnectOpen}
            busy={disconnecting}
            error={disconnectError}
            onConfirm={() => void onConfirmDisconnect()}
            onClose={() => setDisconnectOpen(false)}
          />
        </>
      )}
    </div>
  );
}

/** The Courses row's line. */
export function coursesLabel(courseIds: string[] | null, courses: PickerCourse[]): string {
  if (courseIds === null) return "All courses, including ones you add later";
  if (courseIds.length === 0) return "No courses";
  const codes = courseIds.map((id) => courses.find((c) => c.id === id)?.code).filter(Boolean);
  if (codes.length === courseIds.length) return `Only ${codes.join(", ")}`;
  return `Only ${courseIds.length} ${courseIds.length === 1 ? "course" : "courses"}`;
}

function StatusCard({
  children,
  testid,
  role,
}: {
  children: React.ReactNode;
  testid: string;
  role?: "alert";
}) {
  return (
    <section
      aria-label="Claude"
      data-testid={testid}
      role={role}
      className="py-5 px-6 bg-bg-panel border border-border rounded-md text-md text-text-dim flex items-center flex-wrap gap-y-2"
    >
      {children}
    </section>
  );
}
