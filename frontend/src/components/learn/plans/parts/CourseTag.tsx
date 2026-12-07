// A course's dot and code (board 10's cards and finished rows), the dot in the
// course's colour as the Tutor's sidebar paints it (tutor/sessions.ts).
import { cn } from "@/lib/cn";
import { dotColor } from "../../tutor/sessions";

export function CourseTag({ code, color, className, testId = "plan-course" }: {
  code: string;
  /** The course's colour (`courseColor`). */
  color: string;
  className?: string;
  testId?: string;
}) {
  return (
    <span data-testid={testId} style={dotColor(color)} className={cn("inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-text-dim", className)}>
      <span aria-hidden="true" className="size-2.25 shrink-0 rounded-full bg-(--dot)" />
      <span className="truncate">{code}</span>
    </span>
  );
}
