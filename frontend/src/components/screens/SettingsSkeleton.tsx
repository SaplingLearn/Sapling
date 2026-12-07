"use client";

import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { TopBar } from "../TopBar";
import { FullHeightScreen } from "../FullHeightScreen";
import { SettingsNav } from "../settings/SettingsNav";

/** A text line: the line box of the type it stands in for, with its block
 *  centred in it, so the rows below land where the loaded text puts them. */
function Line({ box, block }: { box: string; block: string }) {
  return (
    <div className={`flex items-center ${box}`}>
      <B className={block} />
    </div>
  );
}

/** Settings.tsx's Profile fields, in order. A field is a 13px label on its
 *  1.5 line, then an input of one such line plus `py-2` and its border; Bio
 *  is the three-row textarea. */
const LABEL_LINE = "h-[calc(var(--fs-md)*1.5)]";
const INPUT = "h-[calc(var(--fs-md)*1.5+--spacing(4.5))]";
const TEXTAREA = "h-[calc(var(--fs-md)*4.5+--spacing(4.5))]";
const FIELDS = [
  { label: "w-15", input: INPUT },
  { label: "w-20", input: INPUT },
  { label: "w-5", input: TEXTAREA },
  { label: "w-13", input: INPUT },
  { label: "w-12", input: INPUT },
];

/**
 * The Profile section while settings load, in the form pane Settings.tsx
 * draws it in: the section header (title, lead, Preview profile), the avatar
 * row, the five fields, and on a phone the Sign out row under them. Each
 * block uses the page's own classes (`max-w-150`, `.settings-field-row`), so
 * nothing moves when the form lands.
 */
export function SettingsSkeleton() {
  return (
    <div
      className="max-w-150"
      data-testid="settings-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading your settings"
    >
      <div aria-hidden>
        {/* SectionHeader: a 25px h2, its 18px lead, the action button. */}
        <div className="flex items-start justify-between gap-3 flex-wrap mb-5">
          <div>
            <Line box="h-6.25" block="w-18 h-5" />
            <Line box="h-4.5 mt-1" block="w-64 h-3" />
          </div>
          <B className="w-25 h-7.5 rounded-sm" />
        </div>
        {/* The avatar, Change avatar and its hint. */}
        <div className="flex gap-4.5 items-center mb-5">
          <B className="size-18 shrink-0 rounded-full" />
          <div className="flex flex-col items-start gap-1.5">
            <B className="w-29 h-7.5 rounded-sm" />
            <Line box="h-4.5" block="w-32 h-3" />
          </div>
        </div>
        {FIELDS.map((f, i) => (
          <div key={i} className="settings-field-row">
            <Line box={LABEL_LINE} block={`${f.label} h-3`} />
            <B className={`w-full rounded-sm ${f.input}`} />
          </div>
        ))}
        {/* A phone's Sign out, under the fields (the nav row has none). */}
        <div className="md:hidden mt-6 pt-5 border-t border-t-border">
          <B className="w-24 h-9.5 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

const noop = () => {};

/**
 * The whole screen before Settings.tsx has run (the route's loading.tsx):
 * its TopBar, the section list on Profile, and the Profile form loading in
 * the pane beside it, in Settings.tsx's own frame.
 */
export function SettingsLoading() {
  return (
    <FullHeightScreen>
      <TopBar
        title="Settings"
        actions={<span className="text-sm text-text-muted">Changes save automatically</span>}
      />
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        <SettingsNav active="profile" onSelect={noop} onSignOut={noop} />
        <div className="flex-1 min-w-0 py-6 px-5 md:px-8 overflow-y-auto">
          <SettingsSkeleton />
        </div>
      </div>
    </FullHeightScreen>
  );
}
