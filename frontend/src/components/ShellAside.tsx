"use client";
// A second window beside the page's own (owner, 2026-12-01): on a computer with
// the side-nav layout, ShellFrame renders an empty slot to the right of the
// rounded page panel, and a screen can render a panel into it through
// `ShellAside`. That panel then sits on the nav's colour next to the page, as
// its own window, rather than inside it. With no slot (phones, the top-nav
// layout) `ShellAside` renders nothing and `useShellAside()` is null, so the
// screen keeps its panel inside the page.
import React, { createContext, useContext, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** The slot element, as a tiny store: setting it notifies only the screens
 *  that read it, never the provider. A provider state change right after
 *  hydration would re-render the shell around a streamed page and leave two
 *  copies of it (ShellFrame.streamedReveal.test.tsx). */
type Slot = {
  get: () => HTMLElement | null;
  set: (el: HTMLElement | null) => void;
  subscribe: (fn: () => void) => () => void;
};

function slotStore(): Slot {
  let el: HTMLElement | null = null;
  const subs = new Set<() => void>();
  return {
    get: () => el,
    set: (next) => {
      if (next === el) return;
      el = next;
      subs.forEach((fn) => fn());
    },
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

const NO_SLOT: Slot = { get: () => null, set: () => {}, subscribe: () => () => {} };
const ShellAsideContext = createContext<Slot>(NO_SLOT);

/** Holds the slot; mounted once by ShellFrame, above both layouts, so swapping
 *  layouts never remounts the page. Its value never changes. */
export function ShellAsideProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(slotStore);
  return <ShellAsideContext.Provider value={store}>{children}</ShellAsideContext.Provider>;
}

const serverSlot = () => null;

/** The slot element (ShellFrame's), or null where the layout has none. */
export function useShellAside(): HTMLElement | null {
  const store = useContext(ShellAsideContext);
  return useSyncExternalStore(store.subscribe, store.get, serverSlot);
}

/** ShellFrame's slot: right of the page panel, empty (and hidden) until a
 *  screen renders into it. */
export function ShellAsideSlot() {
  const { set } = useContext(ShellAsideContext);
  return <div ref={set} data-shell-aside="" className="flex min-w-0 flex-none empty:hidden has-[[data-wide=true]]:flex-1" />;
}

/** Renders `children` in the slot beside the page. */
export function ShellAside({ children }: { children: React.ReactNode }) {
  const el = useShellAside();
  return el ? createPortal(children, el) : null;
}
