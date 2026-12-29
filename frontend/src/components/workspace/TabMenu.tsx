"use client";
/** A tab's menu, opened by a right click or the Menu key. */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";

import type { Side, Tab } from "./workspaceModel";

/** What can be done with a tab and the windows. */
export interface WindowActions {
  /** Whether there are two. */
  two: boolean;
  /** Put a tab in a window of its own; null where there is no room for two. */
  onSplit: ((id: string, side: Side) => void) | null;
  onToOther: (id: string) => void;
  onMerge: () => void;
}

interface Props {
  at: { id: string; x: number; y: number };
  /** The tabs in its row. */
  tabs: Tab[];
  windows: WindowActions;
  onDone: () => void;
  onClose: (ids: string[]) => void;
  onMove: (id: string, to: number) => void;
  /** Null when no tab was closed. */
  onReopen: (() => void) | null;
}

function WindowItems({ id, windows }: { id: string; windows: WindowActions }) {
  const { two, onSplit, onToOther, onMerge } = windows;
  if (!onSplit) return null;
  return (
    <>
      {two ? (
        <>
          <MenuItem onSelect={() => onToOther(id)} data-testid="workspace-menu-other-window">Move to Other Window</MenuItem>
          <MenuItem onSelect={onMerge} data-testid="workspace-menu-merge">Merge Windows</MenuItem>
        </>
      ) : (
        <>
          <MenuItem onSelect={() => onSplit(id, "left")} data-testid="workspace-menu-window-left">New Window on the Left</MenuItem>
          <MenuItem onSelect={() => onSplit(id, "right")} data-testid="workspace-menu-window-right">New Window on the Right</MenuItem>
        </>
      )}
      <MenuSeparator />
    </>
  );
}

export function TabMenu({ at, tabs, windows, onDone, onClose, onMove, onReopen }: Props) {
  const index = tabs.findIndex(t => t.id === at.id);
  const others = tabs.filter(t => t.id !== at.id).map(t => t.id);
  return (
    <Menu open onOpenChange={open => { if (!open) onDone(); }}>
      <MenuTrigger asChild>
        <span aria-hidden="true" className="fixed size-0" style={{ left: at.x, top: at.y }} />
      </MenuTrigger>
      <MenuContent label="Tab" onCloseAutoFocus={e => e.preventDefault()}>
        <MenuItem disabled={!others.length && !windows.two && tabs[index]?.view === "library"} onSelect={() => onClose([at.id])} data-testid="workspace-menu-close">
          Close
        </MenuItem>
        <MenuItem disabled={!others.length} onSelect={() => onClose(others)} data-testid="workspace-menu-close-others">
          Close Others
        </MenuItem>
        <MenuItem disabled={!onReopen} onSelect={() => onReopen?.()} data-testid="workspace-menu-reopen">
          Reopen Closed Tab
        </MenuItem>
        <MenuSeparator />
        <WindowItems id={at.id} windows={windows} />
        <MenuItem disabled={index === 0} onSelect={() => onMove(at.id, index - 1)} data-testid="workspace-menu-left">
          Move Left
        </MenuItem>
        <MenuItem disabled={index === tabs.length - 1} onSelect={() => onMove(at.id, index + 1)} data-testid="workspace-menu-right">
          Move Right
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
