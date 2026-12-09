"use client";
/**
 * Popover — a small card that opens beside the thing it is about, on Radix's
 * Popover: a calendar event's details, say, the way a calendar app shows one.
 *
 * Not modal: the page stays usable, and a press outside or Escape closes it.
 * Radix keeps it on screen (it flips and shifts) and moves focus into it on
 * open. This file only adds Sapling's look, the same card as ui/Menu: the
 * panel colour, a hairline border and the large shadow, and an entrance that
 * grows out of the anchor (popover-in, off under reduced motion).
 *
 *   <Popover open={open} onOpenChange={setOpen}>
 *     <PopoverAnchor virtualRef={anchorRef} />   // or a <PopoverTrigger asChild>
 *     <PopoverContent label="Midterm 2" side="right" align="start">…</PopoverContent>
 *   </Popover>
 */
import React from "react";
import * as RadixPopover from "@radix-ui/react-popover";
import { cn } from "@/lib/cn";

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverAnchor = RadixPopover.Anchor;
export const PopoverClose = RadixPopover.Close;

export interface PopoverContentProps extends React.ComponentPropsWithoutRef<typeof RadixPopover.Content> {
  /** The card's accessible name. */
  label: string;
  /** Card width as a Tailwind class. */
  width?: string;
  /** Where the card is drawn: the page's body by default. A card about
   *  something inside a scaled or inert picture (the landing page's
   *  recording of the dashboard) is drawn inside it, so it scales with it
   *  and stays out of reach. */
  container?: HTMLElement | null;
}

export const PopoverContent = React.forwardRef<HTMLDivElement, PopoverContentProps>(function PopoverContent(
  { label, width = "w-80", className, sideOffset = 8, collisionPadding = 16, container, children, ...rest },
  ref,
) {
  return (
    <RadixPopover.Portal container={container ?? undefined}>
      <RadixPopover.Content
        ref={ref}
        role="dialog"
        aria-label={label}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-300 p-4 flex flex-col gap-3 rounded-md bg-bg-panel border border-border shadow-lg outline-none",
          "origin-[var(--radix-popover-content-transform-origin)] [animation:popover-in_var(--dur-fast)_var(--ease-out)]",
          width,
          className,
        )}
        {...rest}
      >
        {children}
      </RadixPopover.Content>
    </RadixPopover.Portal>
  );
});
