"use client";

/**
 * The Builder's two menus: the course menu and "Focus on"
 * (`Quiz Launcher 7.dc.html` frames 7.11 and 7.13).
 *
 * The prototype draws both as `aria-haspopup="listbox"` buttons over a
 * `role="listbox"` of `role="option"` rows, and so does this: each one picks
 * a single value, which is what a listbox is. What the prototype leaves to the
 * browser is the keyboard, so it is written out here: Arrow keys, Home and
 * End move through the rows, Enter or Space picks, Escape and Tab close, and
 * closing by Escape or by a pick puts focus back on the button that opened
 * it.
 */

import React from "react";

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
  /** The listbox's accessible name, and the prefix of every testid. */
  label: string;
  testid: string;
  options: MenuOption[];
  onPick: (id: string) => void;
  /** The button's classes; the menu supplies nothing visual of its own. */
  triggerClass: string;
  /** Which edge the panel hangs from. */
  align?: "left" | "right";
  /** Panel width, as a Tailwind width class. */
  panelWidth: string;
  children: (open: boolean) => React.ReactNode;
  /** The row's bold/regular label layout differs per menu. */
  renderLabel?: (option: MenuOption) => React.ReactNode;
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
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const rows = React.useRef<(HTMLDivElement | null)[]>([]);
  const id = React.useId();

  const close = React.useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }, []);

  // Focus lands on the chosen row, because that is where a student who
  // opened the menu to change one thing expects to start from.
  React.useEffect(() => {
    if (!open) return;
    const chosen = options.findIndex((o) => o.selected);
    rows.current[chosen >= 0 ? chosen : 0]?.focus();
    // Only when it opens: a re-render with new options must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const move = (to: number) => {
    const n = options.length;
    rows.current[((to % n) + n) % n]?.focus();
  };
  const here = () => rows.current.findIndex((r) => r === document.activeElement);

  const onListKey = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(here() + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        move(here() - 1);
        break;
      case "Home":
        e.preventDefault();
        move(0);
        break;
      case "End":
        e.preventDefault();
        move(options.length - 1);
        break;
      case "Enter":
      case " ": {
        e.preventDefault();
        const picked = options[here()];
        if (picked) {
          onPick(picked.id);
          close(true);
        }
        break;
      }
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
    }
  };

  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={triggerClass}
        data-testid={testid}
      >
        {children(open)}
      </button>
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          onKeyDown={onListKey}
          className={cn(
            "absolute top-[calc(100%+0.5rem)] z-40 flex flex-col gap-0.5 rounded-lg border border-border bg-bg-panel p-1.5 shadow-lg",
            align === "right" ? "right-0" : "left-0",
            panelWidth,
          )}
          data-testid={`${testid}-list`}
        >
          {options.map((o, i) => (
            <div
              key={o.id}
              ref={(el) => {
                rows.current[i] = el;
              }}
              role="option"
              tabIndex={-1}
              aria-selected={o.selected}
              onClick={() => {
                onPick(o.id);
                close(true);
              }}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 outline-none transition-colors hover:bg-bg-subtle focus-visible:bg-bg-subtle focus-visible:ring-2 focus-visible:ring-accent",
                o.selected && "bg-bg-subtle",
              )}
              data-testid={`${testid}-option-${o.id}`}
            >
              {o.leading}
              <span className="flex min-w-0 flex-1 flex-col">
                {renderLabel ? (
                  renderLabel(o)
                ) : (
                  <span className="text-md font-semibold text-text">{o.label}</span>
                )}
                {o.sub && <span className="text-sm text-text-muted">{o.sub}</span>}
              </span>
              {o.selected && (
                <span aria-hidden="true" className="text-md text-accent">
                  ✓
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
