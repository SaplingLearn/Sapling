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
 * The bento: one column on a phone, two from `sm`. From `xl`, three: the
 * Start card across the top (it is the page's one job), then the concept
 * map two columns wide beside Due for review over Your mastery, and History
 * across the foot. One gap, between every tile.
 */
export const BENTO = "grid gap-6 sm:grid-cols-2 xl:grid-cols-3";

/** Where each tile sits. The map spans the two rows beside it, so its top
 *  and bottom are the due card's top and the mastery card's bottom. */
export const TILE = {
  start: "sm:col-span-2 xl:col-span-3",
  due: "xl:col-start-3 xl:row-start-2",
  mastery: "xl:col-start-3 xl:row-start-3",
  map: "h-104 sm:col-span-2 xl:col-start-1 xl:row-span-2 xl:row-start-2 xl:h-auto xl:min-h-96",
  history: "sm:col-span-2 xl:col-span-3",
} as const;

/** A tile's box: the house card, one inset, one gap between its parts. */
export const CARD = "card flex min-w-0 flex-col gap-4 p-5";
/** Every tile's title, above its box. The page title ("Quiz") is the one
 *  serif on the page; the tiles' titles are the body face. */
export const CARD_TITLE = "m-0 text-xl font-semibold tracking-tight text-text";
/** A small card's one figure ("8 questions", "62%"). */
export const FIGURE = "m-0 text-3xl font-semibold leading-tight tracking-tight text-text tabular-nums";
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
  /** No box: the tile's content sits on the page under its title. */
  bare?: boolean;
  /** Classes for the box (or, when bare, the content). */
  bodyClassName?: string;
}

/** One tile of the quiz home: a section named by its title, which sits
 *  above the tile's box rather than inside it. */
export const HomeCard = React.forwardRef<HTMLElement, HomeCardProps>(function HomeCard(
  { title, aside, testid, bare = false, bodyClassName, className, children, ...rest },
  ref,
) {
  const headingId = React.useId();
  const body = bare ? "flex min-h-0 min-w-0 flex-1 flex-col gap-4" : cn(CARD, "flex-1");
  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      className={cn("group/tile flex min-w-0 flex-col gap-2.5", className)}
      data-testid={testid}
      {...rest}
    >
      <div className="flex min-h-8 items-baseline justify-between gap-3">
        <h2 id={headingId} className={CARD_TITLE}>
          {title}
        </h2>
        {aside}
      </div>
      <div className={cn(body, bodyClassName)}>{children}</div>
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
