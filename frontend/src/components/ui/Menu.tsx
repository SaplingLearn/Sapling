"use client";
/**
 * Menu — a button that opens a short list of actions or choices
 * (`role="menu"`), on Radix's DropdownMenu.
 *
 * Radix does the behaviour every hand-built menu here re-did slightly
 * differently: focus moves into the menu on open and back to the button on
 * close, Up/Down/Home/End and type-ahead move between items, Escape and a
 * press outside close it, and the panel flips to stay on screen. Tab does
 * nothing inside an open menu (Radix's rule): Escape is the way out. This file
 * only adds Sapling's look, which was already the same in each copy: a
 * panel-coloured card with a hairline border and the large shadow, and
 * 44px-tall rows.
 *
 *   <Menu>
 *     <MenuTrigger asChild><button aria-label="More">…</button></MenuTrigger>
 *     <MenuContent label="Guide actions" align="end">
 *       <MenuItem onSelect={save}>Save</MenuItem>
 *       <MenuSeparator />
 *       <MenuItem disabled={busy} onSelect={regenerate}>Regenerate</MenuItem>
 *     </MenuContent>
 *   </Menu>
 */
import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/cn";

/** Not modal: the rest of the page stays readable and clickable while a menu
 *  is open, and a press outside just closes it. */
export function Menu({ modal = false, ...rest }: React.ComponentPropsWithoutRef<typeof DropdownMenu.Root>) {
  return <DropdownMenu.Root modal={modal} {...rest} />;
}
export const MenuTrigger = DropdownMenu.Trigger;
export const MenuGroup = DropdownMenu.Group;
export const MenuRadioGroup = DropdownMenu.RadioGroup;

export interface MenuContentProps extends React.ComponentPropsWithoutRef<typeof DropdownMenu.Content> {
  /** The menu's accessible name. */
  label: string;
  /** Panel width as a Tailwind class. */
  width?: string;
}

export const MenuContent = React.forwardRef<HTMLDivElement, MenuContentProps>(function MenuContent(
  { label, width = "w-52.5", className, sideOffset = 6, align = "start", loop = true, children, ...rest },
  ref,
) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        ref={ref}
        aria-label={label}
        sideOffset={sideOffset}
        align={align}
        loop={loop}
        // Open on the first item however the menu was opened (Radix focuses
        // the panel on a mouse open), as Sapling's menus always have.
        // DropdownMenu's types omit this prop; its Menu underneath takes it.
        {...({
          onOpenAutoFocus: (event: Event) => {
            event.preventDefault();
            const panel = event.currentTarget as HTMLElement | null;
            panel?.querySelector<HTMLElement>('[role^="menuitem"]:not([data-disabled])')?.focus();
          },
        } as object)}
        className={cn(
          "fade-in z-300 p-1.5 flex flex-col gap-0.5 rounded-md bg-bg-panel border border-border shadow-lg outline-none",
          width,
          className,
        )}
        {...rest}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
});

const ITEM =
  "flex items-center gap-3 w-full min-h-11 px-3 rounded-sm text-base font-medium text-text text-left no-underline cursor-pointer select-none outline-none " +
  "data-[highlighted]:bg-bg-subtle data-[disabled]:text-ink-400 data-[disabled]:cursor-not-allowed [&_svg]:text-text-dim data-[disabled]:[&_svg]:text-ink-400";

export const MenuItem = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenu.Item>
>(function MenuItem({ className, ...rest }, ref) {
  return <DropdownMenu.Item ref={ref} className={cn(ITEM, className)} {...rest} />;
});

/** A choice in a MenuRadioGroup; the chosen one is bold with a check. */
export const MenuRadioItem = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenu.RadioItem> & { check?: React.ReactNode }
>(function MenuRadioItem({ className, children, check, ...rest }, ref) {
  return (
    <DropdownMenu.RadioItem
      ref={ref}
      className={cn(ITEM, "justify-between whitespace-nowrap data-[state=checked]:font-bold", className)}
      {...rest}
    >
      {children}
      <DropdownMenu.ItemIndicator>{check}</DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
});

/** An on/off choice in a menu: a box (ticked when on) before its label.
 *  Choosing one closes the menu unless `onSelect` calls preventDefault, which
 *  is how a filter list stays open while several are toggled. */
export const MenuCheckboxItem = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenu.CheckboxItem>
>(function MenuCheckboxItem({ className, children, checked, ...rest }, ref) {
  return (
    <DropdownMenu.CheckboxItem ref={ref} checked={checked} className={cn(ITEM, "whitespace-nowrap", className)} {...rest}>
      <CheckBox checked={checked === true} />
      {children}
    </DropdownMenu.CheckboxItem>
  );
});

/** The menu's on/off box, ticked when `checked`: MenuCheckboxItem's, and a
 *  multi-select list's (chat/AttachPicker) beside its options. Decorative:
 *  the row says its state (`aria-checked`, `aria-selected`). */
export function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid place-items-center size-4 shrink-0 rounded-xs border",
        checked ? "bg-accent border-accent" : "border-border-strong bg-bg-panel",
      )}
    >
      {checked && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--accent-fg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 5.2 4.1 7.3 8 3" />
        </svg>
      )}
    </span>
  );
}

/** A heading over a group of rows, for when the rows alone do not say what
 *  choosing one of them does ("Web page / Markdown / PDF" needs the word
 *  "Download" over it). Not focusable and skipped by type-ahead, so it costs
 *  the keyboard nothing. */
export function MenuLabel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <DropdownMenu.Label
      className={cn("py-1.5 px-3 text-sm font-semibold tracking-wide uppercase text-ink-400", className)}
    >
      {children}
    </DropdownMenu.Label>
  );
}

export function MenuSeparator({ className }: { className?: string }) {
  return <DropdownMenu.Separator className={cn("h-px my-1 mx-1.5 bg-border", className)} />;
}
