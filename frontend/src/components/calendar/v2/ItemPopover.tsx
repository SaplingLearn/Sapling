"use client";
// A Month/Week/Semester item opened as a calendar app shows an event: a card
// beside it (ui/Popover), not a panel; the page stays usable. What the card
// shows and does is ItemCard, shared with the Agenda's expanded rows. This is
// only the shell: where it sits, how it closes, and focus.
//
// It closes on Escape or a press outside. Escape first closes an open
// dropdown list, then leaves editing, then closes the card.
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import type { CalItem } from "./calendarModel";
import { ItemCard, type CardControl } from "./ItemCard";
import type { CoveredConcept } from "./useCoverage";

export function ItemPopover({ item, anchor, userId, courses, today, googleConnected, onClose, onChanged, prepareHref = null, coverage }: {
  item: CalItem;
  /** The pill or card it was opened from: the card sits beside it. */
  anchor: HTMLElement | null;
  userId: string;
  courses: readonly EnrolledCourse[];
  today: Date;
  googleConnected: boolean;
  /** `outside`: closed by a press elsewhere (another item, say), so focus
   *  stays where that press put it instead of going back to this item. */
  onClose: (how?: "outside") => void;
  /** Something was written: reload the calendar (and close on a delete). */
  onChanged: (closed: boolean) => void;
  /** Where an upcoming exam's Prepare goes. */
  prepareHref?: string | null;
  /** What it covers, handed in (a recording): not read. */
  coverage?: CoveredConcept[];
}) {
  // Radix measures the anchor through a ref-shaped object.
  const anchorRef = React.useMemo(() => ({ current: anchor }), [anchor]);
  // A press outside the card closes it; focus then belongs to what was pressed.
  const pressedOutside = React.useRef(false);
  const card = React.useRef<CardControl>(null);
  return (
    <Popover open onOpenChange={(open) => { if (!open) onClose(pressedOutside.current ? "outside" : undefined); }}>
      <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
      <PopoverContent label={item.title} side="right" align="start" width="w-[22rem]" className="gap-0 p-0"
        data-testid="calendar-popover"
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-testid="calendar-popover"] [role="listbox"]')) { e.preventDefault(); return; }
          if (card.current?.editing) { e.preventDefault(); card.current.stopEdit(); }
        }}
        onPointerDownOutside={() => { pressedOutside.current = true; }}
        // Focus never goes back from here: the card also unmounts when another
        // item opens (it is swapped, not dismissed), and focusing the old item
        // then would close the new card. CalendarV2's closeItem returns focus
        // on a real dismiss (Escape), and not on a press elsewhere.
        onCloseAutoFocus={(e) => e.preventDefault()}>
        <ItemCard item={item} userId={userId} courses={courses} today={today} googleConnected={googleConnected}
          onChanged={onChanged} control={card} prepareHref={prepareHref} coverage={coverage} />
      </PopoverContent>
    </Popover>
  );
}
