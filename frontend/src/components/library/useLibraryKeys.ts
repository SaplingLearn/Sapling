"use client";
/**
 * The Library's arrow keys: they walk the selection down and up the list,
 * from the page or from the search box. (`/` to focus the search is the
 * SearchField's own `shortcut`.)
 *
 * The visible order is passed in on every render and kept in a ref, so the
 * handler always steers the list as it is now without re-binding each time it
 * is filtered or sorted.
 */
import React from "react";

export interface LibraryKeysInput {
  /** The ids currently listed, in display order. */
  ids: string[];
  searchRef: React.RefObject<HTMLInputElement | null>;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  /** False while another tab is in front of the Library. */
  enabled?: boolean;
}

export function useLibraryKeys({ ids, searchRef, setSelected, enabled = true }: LibraryKeysInput): void {
  const idsRef = React.useRef<string[]>(ids);
  React.useEffect(() => { idsRef.current = ids; }, [ids]);

  React.useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "select" || tag === "textarea"
        || target?.isContentEditable === true;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      // An open menu (the Sort and Type SearchFieldMenus are Radix) already
      // used the arrow to move between its items.
      if (e.defaultPrevented) return;
      // The search box is the one field the arrows still steer the list from.
      if (typing && target !== searchRef.current) return;

      const list = idsRef.current;
      if (!list.length) return;
      e.preventDefault();
      setSelected(prev => {
        const i = list.indexOf(prev ?? "");
        const next = e.key === "ArrowDown"
          ? Math.min(list.length - 1, i + 1)
          : Math.max(0, i - 1);
        return list[next < 0 ? 0 : next];
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchRef, setSelected, enabled]);
}
