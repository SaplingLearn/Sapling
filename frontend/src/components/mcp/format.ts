import { plural } from "@/lib/plural";
import type { McpActivity, McpActivityKind, McpWeekCounts } from "@/lib/mcpApi";

// Wording for the Claude connection surfaces (Settings, consent, Notes). Pure,
// so the stories and tests render the same strings the screens do.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function valid(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Dec 12": the month and day, in the reader's locale order. */
export function shortDate(iso: string | null | undefined): string {
  const d = valid(iso);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
}

/** "just now", "4 min ago", "1 hr ago", "Yesterday", then "Dec 10". */
export function ago(iso: string | null | undefined, nowMs: number): string {
  const d = valid(iso);
  if (!d) return "";
  const diff = Math.max(0, nowMs - d.getTime());
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.round(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.round(diff / HOUR)} hr ago`;
  if (diff < 2 * DAY) return "Yesterday";
  return shortDate(iso);
}

/** The connection's one-line summary under its name. */
export function connectionSummary(
  createdAt: string,
  lastUsedAt: string | null,
  courseCount: number | null,
  nowMs: number,
): string {
  const since = `Since ${shortDate(createdAt)}`;
  const used = lastUsedAt ? `Last used ${ago(lastUsedAt, nowMs)}` : "Not used yet";
  const courses = courseCount === null ? "All courses" : plural(courseCount, "course");
  return [since, used, courses].join(" · ");
}

/** "This week: 3 notes, 1 file, 1 deadline, 1 bug report"; zero kinds are left out. */
export function weekSummary(counts: McpWeekCounts): string {
  const parts = [
    counts.notes ? plural(counts.notes, "note") : "",
    counts.files ? plural(counts.files, "file") : "",
    counts.deadlines ? plural(counts.deadlines, "deadline") : "",
    counts.bug_reports ? plural(counts.bug_reports, "bug report") : "",
  ].filter(Boolean);
  return parts.length ? `This week: ${parts.join(", ")}` : "This week: nothing yet";
}

export const ACTIVITY_LABEL: Record<McpActivityKind, string> = {
  note: "Note",
  file: "File",
  deadline: "Deadline",
  bug_report: "Bug report",
};

export const ACTIVITY_CHIP: Record<McpActivityKind, "accent" | "info" | "warn" | "neutral"> = {
  note: "accent",
  file: "info",
  deadline: "warn",
  bug_report: "neutral",
};

/** "Saved Dynamic programming recap", "Reported: quiz will not start". */
export function activityText(a: McpActivity): string {
  switch (a.kind) {
    case "note":
      return `Saved ${a.title}`;
    case "file":
      return `Uploaded ${a.title}`;
    case "deadline":
      return `Added ${a.title}`;
    case "bug_report":
      return `Reported: ${a.title}`;
  }
}

/** Two letters for the account row's avatar: "Andres Lopez" -> "AL". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}
