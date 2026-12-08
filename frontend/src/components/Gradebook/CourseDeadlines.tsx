import type { GradedAssignment } from "@/lib/types";
import { now } from "@/lib/testMode";

export function CourseDeadlines({ assignments, onOpen }: {
  assignments: GradedAssignment[];
  onOpen: (assignment: GradedAssignment) => void;
}) {
  const today = new Date(now());
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const date = String(today.getDate()).padStart(2, "0");
  const day = `${today.getFullYear()}-${month}-${date}`;
  const upcoming = assignments
    .filter(a => a.due_date && a.due_date >= day && a.points_earned === null)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));

  return (
    <aside className="min-w-0 border border-border rounded-md bg-bg-panel p-4" aria-label="Upcoming deadlines">
      <h2 className="h-serif text-xl mt-0 mb-3">Upcoming deadlines</h2>
      {upcoming.length ? (
        <ol className="list-none p-0 m-0 divide-y divide-border">
          {upcoming.map(assignment => (
            <li key={assignment.id}>
              <button
                type="button"
                className="flex w-full items-baseline gap-3 py-2.5 text-left text-text rounded-sm hover:bg-bg-subtle"
                onClick={() => onOpen(assignment)}
              >
                <time dateTime={assignment.due_date ?? undefined} className="mono text-xs text-text-muted whitespace-nowrap">
                  {new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
                    .format(new Date(assignment.due_date ?? ""))}
                </time>
                <span className="min-w-0 break-words text-md">{assignment.title}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : <p className="m-0 text-sm text-text-muted">No upcoming deadlines.</p>}
    </aside>
  );
}
