"use client";
/** A tab's menu, opened by a right click or the Menu key. */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";

import { sideOf, type Side, type Workspace } from "./workspaceModel";

interface Props {
  at: { id: string; x: number; y: number };
  w: Workspace;
  onDone: () => void;
  onClose: (ids: string[]) => void;
  onMove: (id: string, to: number) => void;
  onReopen: () => void;
  /** Whether there is room for two tabs side by side. */
  canSplit: boolean;
  onPutBeside: (id: string, side: Side) => void;
  onSeparate: (id: string) => void;
}

export function TabMenu({ at, w, onDone, onClose, onMove, onReopen, canSplit, onPutBeside, onSeparate }: Props) {
  const side = sideOf(w, at.id);
  const index = w.tabs.findIndex(t => t.id === at.id);
  const others = w.tabs.filter(t => t.id !== at.id).map(t => t.id);
  return (
    <Menu open onOpenChange={open => { if (!open) onDone(); }}>
      <MenuTrigger asChild>
        <span aria-hidden="true" className="fixed size-0" style={{ left: at.x, top: at.y }} />
      </MenuTrigger>
      <MenuContent label="Tab" onCloseAutoFocus={e => e.preventDefault()}>
        <MenuItem disabled={!others.length && w.tabs[index]?.view === "library"} onSelect={() => onClose([at.id])} data-testid="workspace-menu-close">
          Close
        </MenuItem>
        <MenuItem disabled={!others.length} onSelect={() => onClose(others)} data-testid="workspace-menu-close-others">
          Close Others
        </MenuItem>
        <MenuItem disabled={!w.closed.length} onSelect={onReopen} data-testid="workspace-menu-reopen">
          Reopen Closed Tab
        </MenuItem>
        <MenuSeparator />
        {canSplit && (
          <>
            <MenuItem disabled={side === "left"} onSelect={() => onPutBeside(at.id, "left")} data-testid="workspace-menu-side-left">
              Show on Left Side
            </MenuItem>
            <MenuItem disabled={side === "right"} onSelect={() => onPutBeside(at.id, "right")} data-testid="workspace-menu-side-right">
              Show on Right Side
            </MenuItem>
            {side && (
              <MenuItem onSelect={() => onSeparate(at.id)} data-testid="workspace-menu-separate">
                Separate Tabs
              </MenuItem>
            )}
            <MenuSeparator />
          </>
        )}
        <MenuItem disabled={index === 0} onSelect={() => onMove(at.id, index - 1)} data-testid="workspace-menu-left">
          Move Left
        </MenuItem>
        <MenuItem disabled={index === w.tabs.length - 1} onSelect={() => onMove(at.id, index + 1)} data-testid="workspace-menu-right">
          Move Right
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
