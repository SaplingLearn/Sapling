"use client";
/** A tab's menu, opened by a right click or the Menu key. */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";

import type { Edge, Tab } from "./workspaceModel";

/** What can be done with a row's tabs and the windows. */
export interface WindowActions {
  /** The edges at which this window can be split. */
  edges: Edge[];
  onSplit: (id: string, edge: Edge) => void;
  /** The other windows, by name. */
  others: { at: number; name: string }[];
  onTo: (id: string, window: number) => void;
  onMerge: () => void;
}

const NEW: Record<Edge, string> = {
  left: "New Window on the Left", right: "New Window on the Right", top: "New Window Above", bottom: "New Window Below",
};
const title = (name: string) => name.replace(/\b[a-z]/g, c => c.toUpperCase());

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
  const { edges, onSplit, others, onTo, onMerge } = windows;
  if (!edges.length && !others.length) return null;
  return (
    <>
      {edges.map(edge => (
        <MenuItem key={edge} onSelect={() => onSplit(id, edge)} data-testid={`workspace-menu-window-${edge}`}>{NEW[edge]}</MenuItem>
      ))}
      {others.map(({ at, name }) => (
        <MenuItem key={at} onSelect={() => onTo(id, at)} data-testid={`workspace-menu-to-${name.replace(" ", "-")}`}>
          {`Move to ${title(name)} Window`}
        </MenuItem>
      ))}
      {others.length > 0 && <MenuItem onSelect={onMerge} data-testid="workspace-menu-merge">Merge Windows</MenuItem>}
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
        <MenuItem disabled={!others.length && !windows.others.length && tabs[index]?.view === "library"} onSelect={() => onClose([at.id])} data-testid="workspace-menu-close">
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
