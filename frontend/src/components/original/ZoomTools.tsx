import React from "react";

import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/Menu";
import { nextZoomStep, ZOOM_STEPS, type ZoomMode } from "@/lib/original/zoom";

import { IconButton } from "./IconButton";
import { Glyph } from "./icons";

export interface Zoom {
  percent: number;
  /** What was chosen: a fit, or a percentage. */
  mode: ZoomMode;
  set: (mode: ZoomMode) => void;
}

export function ZoomTools({ zoom }: { zoom: Zoom }) {
  const out = nextZoomStep(zoom.percent, -1);
  const into = nextZoomStep(zoom.percent, 1);
  const percent = `${Math.round(zoom.percent)}%`;
  const choose = (value: string) =>
    zoom.set(value === "width" || value === "page" ? value : Number(value));
  const item = (value: ZoomMode, label: string) => (
    <MenuRadioItem key={value} value={String(value)} check={<Glyph of="check" />}>{label}</MenuRadioItem>
  );
  return (
    <div className="flex items-center gap-0.5 max-md:hidden">
      <IconButton label="Zoom out" icon="zoomOut" data-testid="original-zoom-out" disabled={out === null} onClick={() => out !== null && zoom.set(out)} />
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            title="Zoom level"
            aria-label={`Zoom level, ${percent}`}
            data-testid="original-zoom"
            className="sapHoverWarm h-8.5 min-w-18 px-2 inline-flex items-center justify-center gap-1 border-0 rounded-md bg-transparent text-ink-600 [font-family:inherit] text-base font-bold tabular-nums cursor-pointer"
          >
            {percent}<Glyph of="chevron" size={12} />
          </button>
        </MenuTrigger>
        <MenuContent label="Zoom level" align="center" width="w-44">
          <MenuRadioGroup value={String(zoom.mode)} onValueChange={choose}>
            {item("width", "Fit Width")}
            {item("page", "Fit Page")}
            <MenuSeparator />
            {ZOOM_STEPS.map((step) => item(step, `${step}%`))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <IconButton label="Zoom in" icon="zoomIn" data-testid="original-zoom-in" disabled={into === null} onClick={() => into !== null && zoom.set(into)} />
    </div>
  );
}
