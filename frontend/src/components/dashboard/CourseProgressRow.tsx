"use client";

// Moved out of screens/Dashboard.tsx unchanged, so a surface other than the
// Dashboard (the landing's screens rail) can show the same row without the
// whole screen's module.

import type { CourseProgressEntry } from "@/components/graph/CoursesKey";

// One "My courses" line: colour dot, course code, mastery percentage and the
// four-segment mastery bar.
export function CourseProgressRow({
  entry,
  spacing = 12,
}: {
  entry: CourseProgressEntry;
  /** Space below the row. 0 when the parent spaces its rows itself. */
  spacing?: number;
}) {
  const { course, mastered, learning, struggling, unexplored, total, progress } = entry;
  const pct = Math.round(progress * 100);
  const baseColor = course.color || "var(--accent)";
  const segments = [
    { key: "mastered",   count: mastered,   color: baseColor, opacity: 1,    label: "Mastered" },
    { key: "learning",   count: learning,   color: baseColor, opacity: 0.78, label: "Learning" },
    { key: "struggling", count: struggling, color: baseColor, opacity: 0.55, label: "Struggling" },
    { key: "unexplored", count: unexplored, color: "var(--bg-soft)", opacity: 1, label: "Unexplored" },
  ];

  const body = (
    <>
      <div className="flex justify-between items-center text-sm mb-1">
        <span className="inline-flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-[50%] shrink-0" style={{ background: baseColor }} />
          <strong className="overflow-hidden text-ellipsis whitespace-nowrap">
            {course.course_code || course.course_name}
          </strong>
        </span>
        <span className="mono text-text-dim text-xs shrink-0 ml-2">
          {pct}%
        </span>
      </div>
      {total > 0 ? (
        <div
          className="flex h-2 bg-bg-soft rounded-[var(--r-full)] overflow-hidden"
          title={segments.filter(s => s.count > 0).map(s => `${s.label}: ${s.count}`).join(" · ")}
        >
          {segments.map((s) => s.count > 0 && (
            <div
              key={s.key}
              className="[transition:width_var(--dur)_var(--ease)]" style={{ width: `${(s.count / total) * 100}%`, background: s.color, opacity: s.opacity }}
            />
          ))}
        </div>
      ) : (
        <div className="h-2 bg-bg-soft rounded-[var(--r-full)]" />
      )}
    </>
  );

  return <div style={{ marginBottom: spacing }}>{body}</div>;
}
