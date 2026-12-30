"use client";
/**
 * The Notes page's loading skeleton: the top bar with its tools, the title
 * and paragraphs, a block, and the Clov panel — in the layout the content
 * will take, so nothing shifts when it arrives.
 *
 * It fades out at 720 ms while the content underneath runs its own entrance,
 * exactly as the Library's does. The route's loading.tsx passes `hold`: it has
 * no content underneath yet, so there the skeleton stays until it is replaced.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { Skeleton } from "../Skeleton";
import { usePane } from "../workspace/WorkspaceContext";

function Bar({
  width, height, radius, className,
}: {
  width: number | string;
  height: number;
  radius: number;
  /** The gaps and the one right-aligned bar; the rest is the flex column. */
  className?: string;
}) {
  return (
    <Skeleton
      className={cn("sapSkeleton", className)}
      width={width}
      height={height}
      radius={radius}
    />
  );
}

export function NotesSkeleton({ clovOpen, hold = false }: { clovOpen: boolean; hold?: boolean }) {
  return (
    <div aria-hidden="true" data-testid="notes-skeleton" className={cn("absolute inset-0 z-40 bg-ink-0 flex flex-col pointer-events-none", !hold && "[animation:sapSkelOut_var(--dur)_ease_var(--notes-reveal)_both]")}>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0">
          <div className="h-[--spacing(15)] box-border flex items-center justify-between gap-2 px-3 bg-bg-panel border-b border-b-border">
            <Bar width={34} height={34} radius={10} />
            <Bar width={520} height={28} radius={8} />
            <Bar width={100} height={34} radius={10} />
          </div>
          <div className="max-w-236 my-0 mx-auto pt-9 flex flex-col gap-3">
            <Bar width="52%" height={38} radius={10} />
            <Bar width="26%" height={14} radius={7} className="mb-4.5" />
            <Bar width="22%" height={22} radius={8} />
            <Bar width="100%" height={13} radius={6} />
            <Bar width="95%" height={13} radius={6} />
            <Bar width="82%" height={13} radius={6} className="mb-3.5" />
            <Bar width="100%" height={170} radius={16} className="mb-3.5" />
            <Bar width="26%" height={22} radius={8} />
            <Bar width="100%" height={13} radius={6} />
            <Bar width="90%" height={13} radius={6} />
            <Bar width="64%" height={13} radius={6} />
          </div>
        </div>

        {clovOpen && (
          <div className="w-110 shrink-0 border-l border-l-border py-5 px-6 box-border flex flex-col gap-3.5">
            <Bar width={120} height={22} radius={8} className="mb-2.5" />
            <Bar width="80%" height={72} radius={14} />
            <Bar width="60%" height={48} radius={14} className="self-end" />
            <Bar width="85%" height={96} radius={14} />
            <span className="flex-1" />
            <Bar width="100%" height={52} radius={14} className="mb-5" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Over the page while it opens. A tab shows its notes the moment they are
 *  here; outside the workspace the skeleton keeps the design's beat. */
export function NotesCover({ clovOpen, loading, booted }: {
  clovOpen: boolean; loading: boolean; booted: boolean;
}) {
  const { workspace } = usePane();
  if (workspace) return loading ? <NotesSkeleton clovOpen={clovOpen} hold /> : null;
  return booted ? null : <NotesSkeleton clovOpen={clovOpen} />;
}
