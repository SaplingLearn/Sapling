"use client";

/**
 * What the quiz setup's cards share (the Start card and Due for review, in
 * the Quizzes page's setup dialog, and the Advanced panel's footer): the one
 * card they are drawn as, the type of a card's figure and its note, and the
 * house button at the quiz key's height.
 */

import React from "react";

import { Button, type ButtonProps } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

/** A tile's box: the house card, one inset, one gap between its parts. */
export const CARD = "card flex min-w-0 flex-col gap-4 p-5";
/** Every card's title, above its box, in the body face. */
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
  /** The title names the section for assistive tech only (a dialog whose
   *  own title already says what the card is). */
  hideTitle?: boolean;
}

/** One tile of the quiz home: a section named by its title, which sits
 *  above the tile's box rather than inside it. */
export const HomeCard = React.forwardRef<HTMLElement, HomeCardProps>(function HomeCard(
  { title, aside, testid, bare = false, bodyClassName, hideTitle = false, className, children, ...rest },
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
      {hideTitle ? (
        <h2 id={headingId} className="sr-only">
          {title}
        </h2>
      ) : (
        <div className="flex min-h-8 items-baseline justify-between gap-3">
          <h2 id={headingId} className={CARD_TITLE}>
            {title}
          </h2>
          {aside}
        </div>
      )}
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
