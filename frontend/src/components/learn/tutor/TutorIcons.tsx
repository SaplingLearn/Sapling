import React from "react";

/** The layout glyph the shared Icon set lacks: hide/show the sidebar
 *  (Chat.dc.html's toggle). Decorative: the button names the action. */
export function SidebarGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M9 3v18" />
    </svg>
  );
}

/** New session's filled four-point spark (Chat.dc.html `.x-sidenew`). */
export function NewSessionGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className="shrink-0">
      <path d="M12 2l2.2 6.3a2 2 0 0 0 1.5 1.5L22 12l-6.3 2.2a2 2 0 0 0-1.5 1.5L12 22l-2.2-6.3a2 2 0 0 0-1.5-1.5L2 12l6.3-2.2a2 2 0 0 0 1.5-1.5z" />
    </svg>
  );
}

/** A line glyph at the boards' weights (hf-11/13: 1.8–2px, round caps). */
function Line({ size, width = 1.8, children }: { size: number; width?: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
      {children}
    </svg>
  );
}

/** A plan (the boards' target ◎): the Plan pill and the sidebar's plan rows. */
export function PlanGlyph({ size = 13 }: { size?: number }) {
  return <Line size={size} width={2}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r=".6" /></Line>;
}

/** A chat (the boards' speech bubble): the Chat pill, New chat and the sidebar's chat rows. */
export function ChatGlyph({ size = 13 }: { size?: number }) {
  return <Line size={size} width={1.9}><path d="M5 18l-1 3 4-1.5A8.5 8.5 0 1 0 5 18z" /></Line>;
}

/** Artifacts (the boards' stacked layers). */
export function LayersGlyph({ size = 14 }: { size?: number }) {
  return <Line size={size}><path d="M12 4l8 4-8 4-8-4z" /><path d="M4 12l8 4 8-4" /><path d="M4 16l8 4 8-4" /></Line>;
}

/** A tick (the check bands, the answer box, a done step). */
export function TickGlyph({ size = 14, width = 2.4 }: { size?: number; width?: number }) {
  return <Line size={size} width={width}><path d="M5 12.5l4.5 4.5L19 7.5" /></Line>;
}
