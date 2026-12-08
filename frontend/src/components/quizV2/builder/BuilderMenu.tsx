"use client";

/**
 * The Builder's two menus: the course menu and "Focus on"
 * (`Quiz Launcher 7.dc.html` frames 7.11 and 7.13).
 *
 * Both are the house menu (`ui/Menu`, Radix) holding one radio group, the
 * same build as `ui/SearchFieldMenu`: the button is a `ui/Button`, the arrow
 * keys, Home and End move through the rows, Enter or Space picks, Escape and
 * a press outside close, and focus goes back to the button. All this file
 * adds is the row the two share, which `SearchFieldMenu` cannot draw: a
 * label over a grey line, behind an optional mark.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/Menu";
import { cn } from "@/lib/cn";

export interface MenuOption {
  id: string;
  label: string;
  /** The grey line under the label. */
  sub?: string;
  /** What leads the row: the course's dot. */
  leading?: React.ReactNode;
  selected: boolean;
}

export interface BuilderMenuProps {
  /** The menu's accessible name, and the prefix of every testid. */
  label: string;
  testid: string;
  options: MenuOption[];
  onPick: (id: string) => void;
  /** Layout only (a height to match its row); the look is `ui/Button`'s. */
  triggerClass?: string;
  /** Which edge the panel hangs from. */
  align?: "left" | "right";
  /** Panel width, as a Tailwind width class. */
  panelWidth: string;
  /** What the button says. The chevron after it is the menu's. */
  children: React.ReactNode;
  /** The row's label layout differs per menu. */
  renderLabel?: (option: MenuOption) => React.ReactNode;
}

/** Open on the chosen row, because that is where a student who opened the
 *  menu to change one thing expects to start from; the first row otherwise. */
function focusChosen(event: Event) {
  event.preventDefault();
  const panel = event.currentTarget as HTMLElement | null;
  const row =
    panel?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ??
    panel?.querySelector<HTMLElement>('[role="menuitemradio"]');
  row?.focus();
}

export function BuilderMenu({
  label,
  testid,
  options,
  onPick,
  triggerClass,
  align = "left",
  panelWidth,
  children,
  renderLabel,
}: BuilderMenuProps) {
  const chosen = options.find((o) => o.selected);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button className={cn("group shrink-0 whitespace-nowrap", triggerClass)} data-testid={testid}>
          {children}
          <span
            aria-hidden="true"
            className="grid text-text-muted transition-transform duration-(--dur-fast) group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          >
            <Icon name="chevron-down" size={10} />
          </span>
        </Button>
      </MenuTrigger>
      <MenuContent
        label={label}
        width={panelWidth}
        align={align === "right" ? "end" : "start"}
        // Named by `label` ("Course"), as these two always were. Radix would
        // name it after its button, which here reads "BIO 201 Midterm 2 in 9
        // days": the value, not what the menu chooses.
        aria-labelledby={undefined}
        data-testid={`${testid}-list`}
        // ui/Menu opens on its first row the same way; DropdownMenu's types
        // omit this prop, and its Menu underneath takes it.
        {...({ onOpenAutoFocus: focusChosen } as object)}
      >
        <MenuRadioGroup value={chosen?.id} onValueChange={onPick}>
          {options.map((o) => (
            <MenuRadioItem
              key={o.id}
              value={o.id}
              className="py-2 whitespace-normal"
              check={<Icon name="check" size={14} />}
              data-testid={`${testid}-option-${o.id}`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-3">
                {o.leading}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{renderLabel ? renderLabel(o) : o.label}</span>
                  {o.sub && <span className="text-sm font-normal text-text-muted">{o.sub}</span>}
                </span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
