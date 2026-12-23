"use client";
import React from "react";
import { createPortal } from "react-dom";
import { useOverlayBehaviour } from "@/components/Dialog";
import s from "./StudyModal.module.css";
import { cn } from "@/lib/cn";

/**
 * StudyModal — the shell of the Study hub's centred modal (Exams and
 * Deadlines; the Quiz / Flashcards concept picker that shared it is gone).
 *
 * It used to be an absolutely positioned backdrop + card inside the hub, so
 * the scrim covered the hub's box rather than the viewport (a paper band below
 * it on a short or scrolled page), nothing animated, and Escape did nothing.
 * This portals to <body> with a fixed overlay and takes every modal behaviour
 * — scroll-lock, focus trap, initial focus, focus restore, Escape — from
 * `Dialog`'s `useOverlayBehaviour`, so it can't drift from the app's other
 * modals. Clicking the scrim closes it, as before.
 *
 * It animates both ways (StudyModal.module.css): the scrim fades, the card
 * rises into place on the app's settle curve, and its parts (header, body,
 * footer) follow a beat apart. Closed, it stays on screen for the exit
 * (`EXIT_MS`): no longer a dialog to assistive tech or the keyboard (hidden
 * and inert), the card sinks and the scrim fades, then it unmounts. Reduced
 * motion: no animation and no exit delay.
 */
export interface StudyModalProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  /** Card width in px; capped at the viewport. */
  width: number;
  /** Card max height in px; the card scrolls inside itself past it. */
  maxHeight: number;
  /** Distance from the viewport top in px (capped at 12vh). */
  top: number;
  /** Gap between the card's direct children. */
  gap: number;
  /** Focused when the modal opens, if it is mounted by then; otherwise the
   *  first focusable element is (Dialog's default). */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}

/** The exit's length: StudyModal.module.css `.closing` (--dur-fast, 140ms),
 *  and a frame to spare. */
export const EXIT_MS = 160;

const reducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether the modal is on screen: from opening until its exit has played. */
function usePresence(open: boolean): { present: boolean; closing: boolean } {
  const [present, setPresent] = React.useState(open);
  if (open && !present) setPresent(true);
  React.useEffect(() => {
    if (open || !present) return;
    if (reducedMotion()) { setPresent(false); return; }
    const t = setTimeout(() => setPresent(false), EXIT_MS);
    return () => clearTimeout(t);
  }, [open, present]);
  return { present: present || open, closing: !open && present };
}

export function StudyModal({ open, onClose, label, width, maxHeight, top, gap, initialFocusRef, children }: StudyModalProps) {
  const { mounted, panelRef, onKeyDown } = useOverlayBehaviour({ open, onClose, initialFocusRef });
  const { present, closing } = usePresence(open);

  if (!mounted || !present) return null;

  return createPortal(
    <div
      className={cn(s.overlay, closing && s.closing, "z-100")}
      onKeyDown={onKeyDown}
      aria-hidden={closing || undefined}
      inert={closing || undefined}
      data-testid={closing ? "study-modal-closing" : undefined}
      style={{ "--study-modal-top": `${top}px`, "--study-modal-width": `${width}px`, "--study-modal-max-h": `${maxHeight}px` } as React.CSSProperties}
    >
      <div className={s.backdrop} data-testid="study-modal-backdrop" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role={closing ? undefined : "dialog"}
        aria-modal={closing ? undefined : "true"}
        aria-label={closing ? undefined : label}
        className={s.dialog}
        style={{ gap }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
