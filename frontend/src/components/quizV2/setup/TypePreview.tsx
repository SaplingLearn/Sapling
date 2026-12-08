"use client";

/**
 * The card that opens beside a question type in the picker
 * (`Quiz Setup.dc.html`: 320px wide, the animation, then a caption).
 *
 * The animation is `previews/HowToAnswer`'s, the app's port of
 * `qtype-previews.js`, so it stops for `prefers-reduced-motion` there and
 * shows the answered frame. The card is `pointer-events: none` and sits
 * outside the dialog's panel because the panel scrolls and a card inside it
 * would be clipped by the list it describes.
 */

import React from "react";
import { createPortal } from "react-dom";

import type { QuizV2TypeInfo } from "@/lib/quizV2/types";

import { HowToAnswerScene } from "../previews/HowToAnswer";
import { previewFor } from "../previews/definitions";
import { Glyph } from "./Glyph";
import { TYPE_ICONS } from "./icons";

const WIDTH = 320;
/** The prototype opens it 262px above the tile, and under it when that
 *  would leave the screen. */
const ABOVE = 262;
const MARGIN = 12;

/** "About 45 sec" / "About 2.5 min": the type's own time budget. */
export function timeLabel(ms: number): string {
  if (ms < 60000) return `About ${Math.max(1, Math.round(ms / 1000))} sec`;
  return `About ${Math.round(ms / 6000) / 10} min`;
}

export function positionFor(rect: DOMRect, viewportWidth: number): { left: number; top: number } {
  const left = Math.max(
    MARGIN,
    Math.min(viewportWidth - WIDTH - MARGIN, rect.left + rect.width / 2 - WIDTH / 2),
  );
  const above = rect.top - ABOVE;
  return { left, top: above < 8 ? rect.bottom + 10 : above };
}

export function TypePreview({
  type,
  rect,
  id,
}: {
  type: QuizV2TypeInfo;
  rect: DOMRect;
  id: string;
}) {
  const preview = previewFor(type.key);
  if (!preview) return null;
  const { left, top } = positionFor(rect, window.innerWidth);
  return createPortal(
    <div
      id={id}
      role="tooltip"
      // Above the dialog (z 120). Runtime: it follows the tile. The surface
      // is the app's pop-up card (`ui/Popover`, `ui/Menu`): panel, hairline,
      // medium radius and the large shadow.
      className="pointer-events-none fixed z-[130] flex w-80 flex-col gap-2 rounded-md border border-border bg-bg-panel p-3 shadow-lg"
      style={{ left, top }}
      data-testid="quiz-v2-type-preview-card"
    >
      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-xs bg-sap-100 text-brand-forest">
          <Glyph d={TYPE_ICONS[type.key]} size={13} />
        </span>
        <span className="flex-1 text-base font-semibold text-text">{type.name}</span>
        <span className="text-xs text-text-muted" data-testid="quiz-v2-type-preview-time">
          {timeLabel(type.recommended_ms)}
        </span>
      </div>
      <HowToAnswerScene preview={preview} />
      <span className="text-sm leading-snug text-text">{preview.caption}</span>
    </div>,
    document.body,
  );
}
