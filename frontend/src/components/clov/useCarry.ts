"use client";
/**
 * Carrying something of Clov's into notes on the screen. A press that does not
 * travel is a click, which adds it below the caret; so the keyboard has the
 * same button. Escape puts it back. Not on a phone, where Clov covers the notes.
 */
import React from "react";

import { useLatest } from "@/lib/notes/useLatest";
import { useIsMobile } from "@/lib/useIsMobile";

import type { ClovPage, Point } from "./clovDesk";

/** A press that travels further than this is a drag. */
const DRAG_PX = 4;

export type Carry = (e: React.PointerEvent, put: (page: ClovPage, at: Point) => void) => void;

export function useCarry(targets: ClovPage[]): { at: Point | null; over: boolean; carry: Carry | null } {
  const phone = useIsMobile();
  const latest = useLatest(targets);
  const [held, setHeld] = React.useState<{ at: Point; over: boolean } | null>(null);
  const stop = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stop.current?.(), []);

  const carry = React.useCallback<Carry>((e, put) => {
    if (e.button !== 0) return;
    const from: Point = { x: e.clientX, y: e.clientY };
    let page: ClovPage | undefined;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const at = { x: ev.clientX, y: ev.clientY };
      if (!moved && Math.hypot(at.x - from.x, at.y - from.y) < DRAG_PX) return;
      moved = true;
      ev.preventDefault();
      page = undefined;
      for (const one of latest.current) {
        if (!page && one.aim?.(at)) page = one; else one.aim?.(null);
      }
      setHeld({ at, over: !!page });
    };
    const end = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", key, true);
      stop.current = null;
      latest.current.forEach(one => one.aim?.(null));
      setHeld(null);
    };
    const up = (ev: PointerEvent) => {
      const into = page;
      end();
      if (!moved) return;
      // The click that follows a drag is not one.
      const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
      document.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", swallow, true), 0);
      if (into) put(into, { x: ev.clientX, y: ev.clientY });
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !moved) return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    stop.current?.();
    stop.current = end;
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", end);
    document.addEventListener("keydown", key, true);
  }, [latest]);

  return { at: held?.at ?? null, over: !!held?.over, carry: phone ? null : carry };
}
