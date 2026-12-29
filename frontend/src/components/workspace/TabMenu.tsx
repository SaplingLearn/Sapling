"use client";
/** A tab's menu, opened by a right click or the Menu key. */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";

import { LIBRARY, type Workspace } from "./workspaceModel";

interface Props {
  at: { id: string; x: number; y: number };
  w: Workspace;
  onDone: () => void;
  onClose: (ids: string[]) => void;
  onMove: (id: string, to: number) => void;
  onReopen: () => void;
}

export function TabMenu({ at, w, onDone, onClose, onMove, onReopen }: Props) {
  const index = w.tabs.findIndex(t => t.id === at.id);
  const others = w.tabs.filter(t => t.id !== at.id).map(t => t.id);
  const reopen = (
    <MenuItem disabled={!w.closed.length} onSelect={onReopen} data-testid="workspace-menu-reopen">
      Reopen Closed Tab
    </MenuItem>
  );
  return (
    <Menu open onOpenChange={open => { if (!open) onDone(); }}>
      <MenuTrigger asChild>
        <span aria-hidden="true" className="fixed size-0" style={{ left: at.x, top: at.y }} />
      </MenuTrigger>
      <MenuContent label="Tab" onCloseAutoFocus={e => e.preventDefault()}>
        {at.id === LIBRARY ? (
          <>
            <MenuItem disabled={!others.length} onSelect={() => onClose(others)} data-testid="workspace-menu-close-all">
              Close All Documents
            </MenuItem>
            {reopen}
          </>
        ) : (
          <>
            <MenuItem onSelect={() => onClose([at.id])} data-testid="workspace-menu-close">Close</MenuItem>
            <MenuItem disabled={!others.length} onSelect={() => onClose(others)} data-testid="workspace-menu-close-others">
              Close Others
            </MenuItem>
            {reopen}
            <MenuSeparator />
            <MenuItem disabled={index === 0} onSelect={() => onMove(at.id, index - 1)} data-testid="workspace-menu-left">
              Move Left
            </MenuItem>
            <MenuItem disabled={index === w.tabs.length - 1} onSelect={() => onMove(at.id, index + 1)} data-testid="workspace-menu-right">
              Move Right
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
