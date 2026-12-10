import React from "react";

import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import {
  chatRailStyle,
  editorFrameStyle,
  layoutRowStyle,
  noteDetailRailStyle,
  notesListRailStyle,
} from "@/lib/notes/notetakerLayout";

/** A text line: the line box of the type it stands in for, with its block
 *  centred in it, so what sits below lands where the loaded text puts it. */
function Line({ box, block }: { box: string; block: string }) {
  return (
    <div className={`flex items-center ${box}`}>
      <B className={block} />
    </div>
  );
}

/** The line boxes of page.tsx's type: 13px (`text-md`, `.label-micro`),
 *  12px (`text-sm`) and 11px (`text-xs`), each at the body's 1.5. */
const MD_LINE = "h-[calc(var(--fs-md)*1.5)]";
const SM_LINE = "h-[calc(var(--fs-sm)*1.5)]";
const XS_LINE = "h-[calc(var(--fs-xs)*1.5)]";
/** A `.btn` (13px line, 8px insets, 1px border) and a `.btn--sm` (12px line,
 *  5px insets): New note and the Sapling actions; Link concept and Delete. */
const BTN = "h-[calc(var(--fs-md)*1.5+--spacing(4.5))]";
const BTN_SM = "h-7.5";

/** A `.chip`: 12px line, 3px insets, 1px border. */
const CHIP = "h-6.5 rounded-full";
/** The course filter chips: All, then a few course codes, wrapping as the
 *  codes do in the list's 253px. */
const COURSE_CHIPS = ["w-9", "w-17", "w-21", "w-19", "w-20"];
const TAG_CHIPS = ["w-18", "w-17", "w-13"];
const BODY_LINES = ["w-full", "w-full", "w-5/6", "w-full", "w-11/12", "w-5/6", "w-1/2"];
const INFO_ROWS = ["w-20", "w-14", "w-6"];

/** The notes list (page.tsx's NotesList): its head with the count, search and
 *  course chips, a few note rows, New note. */
function ListSkeleton() {
  return (
    <div className="card p-0 flex flex-col min-h-0 overflow-hidden">
      <div className="pt-3.5 px-4 pb-2.5 border-b border-b-border">
        <div className="flex items-center justify-between mb-2.5">
          <Line box={MD_LINE} block="w-14 h-3" />
          <Line box={XS_LINE} block="w-2 h-2.5" />
        </div>
        <B className="h-9 mb-2.5 rounded-md" />
        <div className="flex flex-wrap gap-1">
          {COURSE_CHIPS.map((w, i) => (
            <B key={i} className={`${w} ${CHIP}`} />
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {["w-3/4", "w-1/2", "w-2/3"].map((w, i) => (
          <div key={i} className="py-2.5 px-3 mb-0.5">
            <Line box={`${MD_LINE} mb-1`} block={`${w} h-3`} />
            <div className={`flex items-center gap-1.5 ${XS_LINE}`}>
              <B className="size-1.75 shrink-0 rounded-full" />
              <B className="w-24 h-2.5" />
            </div>
          </div>
        ))}
      </div>
      <div className="p-2.5 border-t border-t-border">
        <B className={`w-full ${BTN}`} />
      </div>
    </div>
  );
}

/** The editor (page.tsx's NoteEditor, not fullscreen): the title band with
 *  the fullscreen toggle, body lines, the save-status foot. */
function EditorSkeleton() {
  return (
    <div className="p-0 flex flex-col min-h-0 overflow-hidden w-full border border-border bg-bg-panel rounded-lg shadow-sm">
      <div className="border-b border-b-border flex items-start gap-3 pt-5 px-7 pb-4">
        {/* The 30px title at 1.2. */}
        <Line box="flex-1 min-w-0 h-9" block="w-1/2 h-7" />
        <B className="w-8.5 h-6 shrink-0" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto py-5 px-7">
        {/* Body lines at the editor's 15px / 1.7. */}
        {BODY_LINES.map((w, i) => (
          <Line key={i} box="h-6.5" block={`${w} h-3.5`} />
        ))}
      </div>
      <div className="border-t border-t-border flex items-center justify-between gap-3 py-2.5 px-5.5 bg-bg-inset">
        <Line box={XS_LINE} block="w-24 h-2.5" />
        <Line box={XS_LINE} block="w-26 h-2.5" />
      </div>
    </div>
  );
}

/** A detail card: `.card` at the page's padding, its micro label. */
function DetailCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card p-(--pad-lg)">
      <Line box={`${MD_LINE} mb-2.5`} block={`${label} h-3`} />
      {children}
    </div>
  );
}

/** The detail rail (page.tsx's NoteDetail): Linked concepts, Tags, Sapling
 *  actions, Note info. */
function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4 min-h-0 overflow-y-auto">
      <DetailCard label="w-27">
        <Line box={SM_LINE} block="w-full h-2.5" />
        <Line box={SM_LINE} block="w-1/3 h-2.5" />
        <B className={`w-full mt-2.5 ${BTN_SM}`} />
      </DetailCard>
      <DetailCard label="w-8">
        <div className="flex flex-wrap gap-1.5">
          {TAG_CHIPS.map((w, i) => (
            <B key={i} className={`${w} ${CHIP}`} />
          ))}
        </div>
      </DetailCard>
      <DetailCard label="w-25">
        <div className="flex flex-col gap-1.5">
          {Array.from({ length: 4 }, (_, i) => (
            <B key={i} className={`w-full ${BTN}`} />
          ))}
        </div>
      </DetailCard>
      <DetailCard label="w-17">
        <div className="grid grid-cols-[auto_1fr] gap-y-1.5 gap-x-3">
          {INFO_ROWS.map((w, i) => (
            <React.Fragment key={i}>
              <Line box={SM_LINE} block="w-12 h-2.5" />
              <Line box={SM_LINE} block={`${w} h-2.5`} />
            </React.Fragment>
          ))}
        </div>
        <B className={`w-full mt-3 ${BTN_SM}`} />
      </DetailCard>
    </div>
  );
}

/**
 * The notetaker while the notes load (page.tsx) and before the page has
 * mounted (loading.tsx): the editor layout's three open rails and the closed
 * chat rail, in the page's own root, rails and classes, so nothing moves when
 * the notes land.
 */
export function NotetakerSkeleton() {
  return (
    <div
      className="flex flex-col h-full"
      role="status"
      aria-busy="true"
      aria-label="Loading your notes"
      data-testid="notetaker-skeleton"
    >
      <div style={layoutRowStyle(false)} aria-hidden>
        <div style={notesListRailStyle(false)}>
          <ListSkeleton />
        </div>
        <div className="flex-1 min-w-0 flex justify-center">
          <div style={editorFrameStyle(false)}>
            <EditorSkeleton />
          </div>
        </div>
        <div style={noteDetailRailStyle(false)}>
          <DetailSkeleton />
        </div>
        {/* The closed chat rail: no width, but the row's gap before it. */}
        <div style={chatRailStyle(false)} />
      </div>
    </div>
  );
}
