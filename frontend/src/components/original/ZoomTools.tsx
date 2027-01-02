"use client";
/** Smaller, larger, and a menu of sizes, for the pages of a document. */
import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/Menu";
import { nextZoomStep, ZOOM_STEPS, type ZoomMode } from "@/lib/original/zoom";

const TOOL = "size-10 justify-center p-0";

function Step({ label, sign, to, set, testid }: {
  label: string; sign: string; to: number | null; set: (mode: ZoomMode) => void; testid: string;
}) {
  return (
    <Button variant="ghost" className={`${TOOL} hidden @lg:inline-flex`} aria-label={label} title={label} aria-disabled={to === null} data-testid={testid} onClick={() => { if (to !== null) set(to); }}>
      <span aria-hidden className="text-lg leading-none">{sign}</span>
    </Button>
  );
}

export function ZoomTools({ percent, mode, set }: { percent: number; mode: ZoomMode; set: (mode: ZoomMode) => void }) {
  const shown = `${Math.round(percent)}%`;
  const item = (value: ZoomMode, label: string) => (
    <MenuRadioItem key={value} value={String(value)} check={<Icon name="check" size={14} />}>{label}</MenuRadioItem>
  );
  return (
    <div className="flex items-center">
      <Step label="Zoom out" sign={"\u2212"} to={nextZoomStep(percent, -1)} set={set} testid="original-zoom-out" />
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" className="min-w-16 justify-center px-2 tabular-nums" title="Zoom" aria-label={`Zoom, ${shown}`} data-testid="original-zoom">{shown}</Button>
        </MenuTrigger>
        <MenuContent label="Zoom" align="center" width="w-44">
          <MenuRadioGroup value={String(mode)} onValueChange={v => set(v === "width" || v === "page" ? v : Number(v))}>
            {item("width", "Fit Width")}
            {item("page", "Fit Page")}
            <MenuSeparator />
            {ZOOM_STEPS.map(step => item(step, `${step}%`))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <Step label="Zoom in" sign="+" to={nextZoomStep(percent, 1)} set={set} testid="original-zoom-in" />
    </div>
  );
}
