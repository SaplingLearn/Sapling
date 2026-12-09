"use client";

/**
 * What the quiz home's tiles share, so the five of them are one page: where
 * each sits in the bento, the one card they are all drawn as, the type of a
 * card's figure and its note, and the house button at the quiz key's height.
 */

import React from "react";

import { Button, type ButtonProps } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

/**
 * The bento: one column on a phone, two from `sm`, and from `xl` the concept
 * map as a tall tile beside the other three, with History the full width
 * below. One gap, between every tile.
 */
export const BENTO =
  "grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,--spacing(104))_minmax(0,1fr)_minmax(0,1fr)]";

/** Where each tile sits. The map spans the two rows beside it, so its top
 *  and bottom are the Start card's top and the small cards' bottom. */
export const TILE = {
  start: "sm:col-span-2 xl:col-start-2 xl:row-start-1",
  due: "xl:col-start-2 xl:row-start-2",
  mastery: "xl:col-start-3 xl:row-start-2",
  map: "h-104 sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-span-2 xl:row-start-1 xl:h-auto",
  history: "sm:col-span-2 xl:col-span-3",
} as const;

/** Every tile: the house card, one inset, one gap between its parts. */
export const CARD = "card flex min-w-0 flex-col gap-4 p-5";
/** Every tile's title. */
export const CARD_TITLE = "h-serif m-0 text-2xl text-text";
/** A small card's one figure ("8 questions", "62%"). */
export const FIGURE = "h-serif m-0 text-4xl leading-tight text-text tabular-nums";
/** The muted line under a figure, and a card's "nothing here yet". */
export const NOTE = "m-0 text-md text-text-muted";
/** A note at the start of a row of buttons (the Start card's summary, the
 *  Advanced panel's footer): beside them while it fits there, and on its
 *  own line above them when it does not. */
export const NOTE_PLACE = "m-0 min-w-52 flex-1";

export interface HomeCardProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  title: string;
  /** A short note at the end of the title's row. */
  aside?: React.ReactNode;
  testid?: string;
}

/** One tile of the quiz home: a section named by its title. */
export const HomeCard = React.forwardRef<HTMLElement, HomeCardProps>(function HomeCard(
  { title, aside, testid, className, children, ...rest },
  ref,
) {
  const headingId = React.useId();
  const heading = (
    <h2 id={headingId} className={CARD_TITLE}>
      {title}
    </h2>
  );
  return (
    <section ref={ref} aria-labelledby={headingId} className={cn(CARD, className)} data-testid={testid} {...rest}>
      {aside ? <div className="flex items-baseline justify-between gap-3">{heading}{aside}</div> : heading}
      {children}
    </section>
  );
});

/**
 * A house button at the height of the quiz's large key (`Raised size="lg"`,
 * 40px): the home's secondary and ghost buttons sit beside that key, and two
 * buttons side by side are one height.
 */
export function HomeButton({ className, ...rest }: Omit<ButtonProps, "size">) {
  return <Button size="lg" className={cn("h-10 justify-center whitespace-nowrap", className)} {...rest} />;
}
