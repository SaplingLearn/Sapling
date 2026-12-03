"use client";
import { Icon } from "../Icon";
import { retentionHref } from "@/context/RetentionDueContext";

/** Spec §13 A126: the Dashboard's "a retention check is due" card. A nudge,
 *  never the check itself — opening one commits its pose, so only the
 *  student's click on Study does that. */
export function RetentionDueCard({ courseIds, navigate }: { courseIds: string[]; navigate: (href: string) => void }) {
  return (
    <div
      data-testid="dashboard-retention-due"
      role="status"
      className="card fade-in py-3.5 px-4.5 flex flex-wrap gap-3.5 items-center border-accent-border [background:var(--accent-soft)]"
    >
      <Icon name="bell" size={16} />
      <div className="flex-1 min-w-45 text-md">
        <strong>A retention check is due.</strong> A few questions on what you studied a while ago, with no hints.
      </div>
      <button
        className="btn btn--sm btn--primary"
        data-testid="dashboard-retention-open"
        onClick={() => navigate(retentionHref(courseIds))}
      >
        Check what you remember
      </button>
    </div>
  );
}
