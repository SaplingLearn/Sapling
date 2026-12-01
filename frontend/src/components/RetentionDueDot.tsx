import React from "react";
import { cn } from "@/lib/cn";

/** The nav's destination that hosts the retention check (Study's cards mode). */
export const RETENTION_NAV_HREF = "/study";

/** Spec §13 A126: the small "retention check due" mark the nav shows on its
 *  Study entry while a delayed retention check is open for the student. A
 *  ring in the rail's fill makes it read cut out of whatever it overlaps;
 *  `overlay` pins it to the corner of an icon button (which must be relative). */
export function RetentionDueDot({ testid, overlay = false }: { testid: string; overlay?: boolean }) {
  return (
    <span
      role="img"
      aria-label="Retention check due"
      title="Retention check due"
      data-testid={testid}
      className={cn(
        "fade-in inline-block shrink-0 size-[7px] rounded-full bg-alert-warn shadow-[0_0_0_2px_var(--sidenav-bg,var(--bg-panel))]",
        overlay && "absolute -top-0.5 -right-[3px]",
      )}
    />
  );
}
