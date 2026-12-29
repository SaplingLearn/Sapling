import React from "react";

import { cn } from "@/lib/cn";
import { Glyph } from "./icons";

export const ICON_BUTTON =
  "sapHoverWarm w-8.5 h-8.5 shrink-0 grid place-items-center border-0 rounded-md bg-transparent text-ink-600 cursor-pointer disabled:text-ink-400 disabled:cursor-default aria-disabled:text-ink-400 aria-disabled:cursor-default";

type Props = React.ComponentPropsWithRef<"button"> & {
  label: string;
  icon: React.ComponentProps<typeof Glyph>["of"];
};

/** A square button that is only its icon; `label` is its name and tooltip. */
export function IconButton({ label, icon, className, title, ...rest }: Props) {
  return (
    <button type="button" aria-label={label} title={title ?? label} className={cn(ICON_BUTTON, className)} {...rest}>
      <Glyph of={icon} />
    </button>
  );
}
