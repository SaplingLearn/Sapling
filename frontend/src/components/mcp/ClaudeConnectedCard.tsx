"use client";
import React from "react";
import { CircleCheck } from "lucide-react";
import { Button, Chip, Switch } from "@/components/ui";
import { ConnectionCard } from "@/components/connections/ConnectionCard";
import type { McpActivity, McpConnection, McpScopeKey, McpWeekCounts } from "@/lib/mcpApi";
import { ACTIVITY_CHIP, ACTIVITY_LABEL, activityText, ago, connectionSummary, weekSummary } from "./format";

/** The write abilities, in the order Settings lists them. */
export const SCOPE_ROWS: { key: McpScopeKey; title: string; body: string }[] = [
  { key: "notes", title: "Save notes and text", body: "Recaps, pasted text and summaries of your chats" },
  { key: "files", title: "Upload files", body: "PDFs, slides and images, added to your course library" },
  { key: "deadlines", title: "Add deadlines", body: "Exams and assignments, for example from a syllabus" },
  { key: "bugs", title: "Send bug reports", body: "With what happened, the steps and the error text" },
];

/**
 * A boxed notice in the accent tint, for news about the Claude connection
 * (`ui/InlineBanner` is the full-width strip under a page header, a
 * different shape). `role="status"`, with optional actions on the right.
 */
export function ClaudeNotice({
  icon,
  actions,
  testid,
  children,
}: {
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  testid?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      data-testid={testid}
      className="flex gap-3 items-center py-3 px-3.5 rounded-sm bg-accent-soft border border-accent-border"
    >
      {icon}
      <div className="flex-1 min-w-0 text-md text-accent-ink">{children}</div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

/** Shown once, on the first visit after Claude connected. */
export function ClaudeConnectedBanner() {
  return (
    <ClaudeNotice
      testid="mcp-connected-banner"
      icon={<CircleCheck aria-hidden size={18} strokeWidth={2} className="shrink-0 text-brand-forest" />}
    >
      <span className="font-semibold">Claude is connected.</span> Try asking it to save a recap of what you just
      studied.
    </ClaudeNotice>
  );
}

/**
 * Settings > Connected accounts, Claude connected: the connection's summary
 * and Disconnect, a switch per write ability, and the course picker's row.
 * Presentational: `ClaudeSection` owns the PATCH and its rollback.
 */
export function ClaudeConnectedCard({
  connection,
  coursesLabel,
  nowMs,
  onToggle,
  onChooseCourses,
  onDisconnect,
  open = true,
  onToggleOpen,
}: {
  connection: McpConnection;
  /** The Courses row's line: every course, or the chosen ones. */
  coursesLabel: string;
  nowMs: number;
  onToggle: (key: McpScopeKey, next: boolean) => void;
  onChooseCourses: () => void;
  onDisconnect: () => void;
  /** The abilities and courses are shown (Collapse / Expand in the header). */
  open?: boolean;
  onToggleOpen: () => void;
}) {
  const courseCount = connection.course_ids === null ? null : connection.course_ids.length;
  return (
    <ConnectionCard
      idBase="mcp"
      testid="mcp-connected"
      name="Claude"
      status={{ label: "Connected", tone: "ok" }}
      meta={<span data-testid="mcp-summary">{connectionSummary(connection.created_at, connection.last_used_at, courseCount, nowMs)}</span>}
      actions={
        <Button variant="danger" size="sm" onClick={onDisconnect} data-testid="mcp-disconnect">
          Disconnect
        </Button>
      }
      open={open}
      onToggleOpen={onToggleOpen}
    >
      <div className="pt-2 px-8 pb-3">
        <SettingRow title="See your courses and progress" body="Needed for everything below">
          <span className="text-sm text-text-muted">Always on</span>
        </SettingRow>
        {SCOPE_ROWS.map((row) => (
          <SettingRow key={row.key} title={row.title} body={row.body}>
            <Switch
              checked={connection.scopes[row.key]}
              onChange={(next) => onToggle(row.key, next)}
              label={row.title}
              testid={`mcp-scope-${row.key}`}
            />
          </SettingRow>
        ))}
        <SettingRow title="Courses" body={coursesLabel} last>
          <Button size="sm" onClick={onChooseCourses} data-testid="mcp-choose-courses">
            Choose courses
          </Button>
        </SettingRow>
      </div>
    </ConnectionCard>
  );
}

function SettingRow({
  title,
  body,
  last = false,
  children,
}: {
  title: string;
  body: string;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={last ? "flex items-center gap-4 pt-3.5 pb-1.5" : "flex items-center gap-4 py-3.5 border-b border-border"}>
      <div className="flex-1">
        <div className="text-base font-semibold text-text">{title}</div>
        <div className="text-sm text-text-muted">{body}</div>
      </div>
      {children}
    </div>
  );
}

/** What Claude did lately, newest first, with this week's counts. */
export function ClaudeActivity({
  activity,
  weekCounts,
  nowMs,
}: {
  activity: McpActivity[];
  weekCounts: McpWeekCounts;
  nowMs: number;
}) {
  return (
    <section
      aria-labelledby="mcp-activity-heading"
      data-testid="mcp-activity"
      className="bg-bg-panel border border-border rounded-md shadow-sm"
    >
      <div className="flex items-baseline gap-3 flex-wrap pt-5.5 px-7 pb-2.5">
        <h3 id="mcp-activity-heading" className="h-serif m-0 text-xl flex-1">
          Recent activity
        </h3>
        <span data-testid="mcp-week-counts" className="text-sm text-text-muted">
          {weekSummary(weekCounts)}
        </span>
      </div>
      {activity.length === 0 ? (
        <p data-testid="mcp-activity-empty" className="m-0 px-7 pb-4 text-md text-text-dim">
          Nothing from Claude yet. Try asking it to save a recap of what you just studied.
        </p>
      ) : (
        <ul className="list-none m-0 px-3.5 pb-2.5">
          {activity.map((a, i) => (
            <li
              key={`${a.kind}-${a.created_at}-${i}`}
              data-testid={`mcp-activity-row-${i}`}
              className="flex items-center gap-3.5 py-3 px-3.5 rounded-sm hover:bg-bg-subtle"
            >
              <span className="w-24 shrink-0">
                <Chip variant={ACTIVITY_CHIP[a.kind]}>{ACTIVITY_LABEL[a.kind]}</Chip>
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-md text-text">{activityText(a)}</div>
                <div className="text-sm text-text-muted">
                  {[a.course_code, ago(a.created_at, nowMs)].filter(Boolean).join(" · ")}
                </div>
              </div>
              {a.href?.startsWith("/") && (
                <a href={a.href} className="btn btn--link" data-testid={`mcp-activity-open-${i}`}>
                  Open<span className="sr-only">: {activityText(a)}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3 flex-wrap px-7 pt-3 pb-5 border-t border-border">
        <span className="text-sm text-text-muted">What Claude saved stays in Sapling if you disconnect.</span>
      </div>
    </section>
  );
}
