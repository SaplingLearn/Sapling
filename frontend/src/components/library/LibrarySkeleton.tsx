"use client";
/**
 * The full-page skeleton the Library shows until its documents first
 * arrive: the header, the filter row, and nine rows (or eight cards) in the
 * layout the content will take, so nothing shifts when it arrives. It
 * overlays the page and is gone the moment the data is there; a revisit
 * has the data cached and never shows it (lib/readCache.ts).
 * Its columns are the scope's own (`listColumns`): a course drops the Course
 * column, the Trash widens the last one for Restore.
 *
 * Built on the repo's `Skeleton` primitive, with the design's gradient: the
 * primitive's `.skeleton` class carries the app's shimmer, and
 * `.sapSkeleton` (library-notes.css) replaces the colours and the 1.6 s
 * timing with the handoff's.
 */
import React from "react";

import { Skeleton } from "../Skeleton";
import { CONTROL_H } from "./primitives";
import { usePane } from "../workspace/WorkspaceContext";

import { listColumns } from "./rowModel";

/** Which columns the list has: the scope's (rowModel.listColumns). */
interface Columns {
  cols: string;
  showCourse: boolean;
  isTrash: boolean;
  half: boolean;
}
function Bar(props: {
  width: number | string;
  height: number;
  radius: number;
  style?: React.CSSProperties;
}) {
  return (
    <Skeleton
      className="sapSkeleton"
      width={props.width}
      height={props.height}
      radius={props.radius}
      style={props.style}
    />
  );
}

/** A row's last cell: the Trash's Restore button, else the menu dots (the
 *  design's 20x6 bar, which designCoverage.test finds by these literals). */
const RESTORE_BAR = { width: 72, height: CONTROL_H / 2, radius: 6 };
const MENU_DOTS_BAR = { width: 20, height: 6, radius: 3 };

function SkeletonRow({ cols, showCourse, isTrash, half }: Columns) {
  return (
    <div className="grid gap-3 items-center py-3 px-3.5 rounded-[12px]" style={{ gridTemplateColumns: cols }}>
      <Bar width={20} height={20} radius={5} />
      <div className="flex items-center gap-3.5">
        <Bar width={30} height={38} radius={5} style={{ flexShrink: 0 }} />
        <div className="flex-1 flex flex-col gap-[7px]">
          <Bar width="46%" height={13} radius={6} />
          <Bar width="30%" height={10} radius={5} style={{ opacity: 0.7 }} />
        </div>
      </div>
      {showCourse && <Bar width={80} height={12} radius={6} />}
      {!half && <Bar width={70} height={12} radius={6} />}
      {!half && <Bar width={24} height={12} radius={6} style={{ justifySelf: "end" }} />}
      <Bar width={44} height={12} radius={6} style={{ justifySelf: "end" }} />
      <Bar {...(isTrash ? RESTORE_BAR : MENU_DOTS_BAR)} style={{ justifySelf: "end" }} />
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="rounded-[14px] border border-[rgba(42,39,31,0.08)] overflow-hidden bg-bg-panel">
      <div className="h-44 bg-[#F2EFE8] pt-4 px-5.5 pb-0 box-border">
        <Bar width="100%" height={160} radius={0} style={{ borderRadius: "4px 4px 0 0" }} />
      </div>
      <div className="pt-3 px-3.5 pb-3.5 flex flex-col gap-2">
        <Bar width="70%" height={13} radius={6} />
        <Bar width="45%" height={10} radius={5} style={{ opacity: 0.7 }} />
      </div>
    </div>
  );
}

export function LibrarySkeleton({
  view,
  showCourse: wanted = true,
  isTrash = false,
}: {
  view: "list" | "panel";
  /** The scope shows a Course column (every scope but a single course). */
  showCourse?: boolean;
  isTrash?: boolean;
  /** Pause the fade (inside its delay): the documents are not here yet. */
}) {
  const { half } = usePane();
  const showCourse = wanted && !half;
  const columns: Columns = { cols: listColumns({ isTrash, showCourse, half }), showCourse, isTrash, half };
  return (
    <div aria-hidden="true" data-testid="library-skeleton" className="absolute inset-0 z-40 bg-ink-0 pt-9 pr-16 pb-0 pl-14 half:px-6 box-border flex flex-col pointer-events-none">
      <div className="flex items-center gap-4 mb-6">
        <div className="flex flex-col gap-3.5 shrink-0">
          <Bar width={124} height={40} radius={10} style={{ flexShrink: 0 }} />
        </div>
        <Bar
          width="100%"
          height={CONTROL_H}
          radius={12}
          style={{ flex: 1, minWidth: 0, maxWidth: 840, marginLeft: 24 }}
        />
        <Bar
          width={136}
          height={CONTROL_H}
          radius={12}
          style={{ flexShrink: 0, marginLeft: "auto" }}
        />
      </div>

      <div className="flex items-center gap-3 pb-3.5 border-b border-b-[rgba(42,39,31,0.10)]">
        {/* The course switcher. No second bar: the Trash chip that sat
            beside it is now the switcher's last option. */}
        <Bar width={230} height={40} radius={12} />
        <span className="flex-1" />
        <Bar width={184} height={40} radius={12} />
      </div>

      {view === "list" ? (
        <div className="flex flex-col gap-1 pt-1.5">
          <div className="grid gap-3 pt-3 px-3.5 pb-2" style={{ gridTemplateColumns: columns.cols }}>
            <Bar width={20} height={20} radius={5} />
            <Bar width={48} height={11} radius={5} />
            {showCourse && <Bar width={52} height={11} radius={5} />}
            {!half && <Bar width={38} height={11} radius={5} />}
            {!half && <Bar width={40} height={11} radius={5} style={{ justifySelf: "end" }} />}
            <Bar width={44} height={11} radius={5} style={{ justifySelf: "end" }} />
            <span />
          </div>
          {Array.from({ length: 9 }).map((_, i) => <SkeletonRow key={i} {...columns} />)}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,_minmax(250px,_1fr))] gap-6 pt-5">
          {Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      )}
    </div>
  );
}
