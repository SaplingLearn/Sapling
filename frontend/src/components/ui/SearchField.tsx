"use client";
import React from "react";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

/**
 * SearchField — the one search input.
 *
 * An audit (Trov handoff #35) found 19 private copies: Library, Study Guides,
 * Quiz, Tree, Social, Notetaker ×2, five admin fields, three course pickers,
 * Learn, Wiki and News. They had 10 heights, 3 magnifier drawings, 6 focus
 * treatments (two of them invisible), and nine were named only by their
 * placeholder. This is the shared one: the framed look of the rebuilt
 * Library header, on tokens the way the Study Guides toolbar already was.
 *
 * The wrapper owns the chrome and the focus ring (`:focus-within`, so the
 * ring shows however the input got focus); the input is bare and fills it.
 * It is `type="search"` with the WebKit × hidden, because the field draws
 * its own clear button.
 *
 * Esc is two-step. With text in the field, Esc clears it and stops there:
 * `preventDefault` + `stopPropagation`, so a modal, a Sheet or onboarding's
 * window handler does not also close or go Back. With the field empty, Esc
 * is left alone and bubbles to whatever owns it. A field made read-only or
 * disabled through `inputProps` never clears: no ×, and Esc bubbles. Esc
 * that ends an IME composition is the IME's, never a clear.
 *
 * Inside a Radix layer (`ui/Popover`, `ui/Menu`) the host must cooperate:
 * Radix catches Esc on `document` in the capture phase, before this field
 * sees it, so the host's `onEscapeKeyDown` should `preventDefault()` while
 * the field has text, or the first Esc closes the layer with the text in it.
 *
 * Presentational and controlled: `onChange` fires on every keystroke.
 * Fetching, race guards and matching stay with the caller; a server search
 * listens on `onDebouncedChange` instead. It is NOT a combobox — a picker
 * that needs one passes its `role`/`aria-*` through `inputProps`.
 */
export interface SearchFieldProps {
  value: string;
  /** Every keystroke, never debounced. Also called with "" on clear. */
  onChange: (value: string) => void;
  /** Required: the input's accessible name. The placeholder never is. */
  label: string;
  placeholder?: string;
  /** 36 / 44 / 56px. `sm` for toolbars and tables, `lg` for page heroes. */
  size?: "sm" | "md" | "lg";
  /** `bare` drops the border, fill and height so a host bar can draw them
   *  (style the host's `:focus-within`, or focus will be invisible). */
  variant?: "field" | "bare";
  /** Show the × while there is text. Default true. */
  clearable?: boolean;
  /** Esc clears when there is text (see above). Default true. */
  escapeClears?: boolean;
  /** "/" anywhere outside an editable field focuses this one; shows a hint. */
  shortcut?: "/";
  /** For server searches: fires `debounceMs` after typing stops, and at
   *  once when the field becomes empty (×, Esc, deleting, or the parent).
   *  Not on mount. */
  onDebouncedChange?: (value: string) => void;
  /** Default 200. */
  debounceMs?: number;
  /** Swaps the magnifier for a spinner and sets `aria-busy`. Screen readers
   *  don't announce that on an input: say "Searching…" through `status`. */
  loading?: boolean;
  /** A visually hidden polite live region, e.g. "4 guides found" or the
   *  no-results copy. Pass it from the first render (even as "") so the
   *  region exists before it first changes. */
  status?: string;
  /** Controls inside the field, before the × (the Library's Sort/Type). */
  trailing?: React.ReactNode;
  /** Wrap in `role="search"`: page-level fields only, one per page. */
  landmark?: boolean;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Runs before the built-in keys; `preventDefault()` skips them. */
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  inputProps?: Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    | "value"
    | "onChange"
    | "type"
    | "onKeyDown"
    | "placeholder"
    | "autoFocus"
    | "className"
    | "aria-busy"
    | "aria-keyshortcuts"
  >;
  /** On the native <input> (tests fire change on it); the × is `${testid}-clear`. */
  testid?: string;
  /** Layout only — never the field's own look. It fills a flex row by
   *  default (`flex-auto`); narrow it here (e.g. `flex-[0_1_354px]`).
   *  Merged with `cn`, so a class here wins over the field's own. */
  className?: string;
  style?: React.CSSProperties;
}

const ICON_SIZE = { sm: 15, md: 17, lg: 20 } as const;

/* The wrapper owns the chrome and the focus ring; the input is bare and
   fills it. Focus turns the border --accent (about 5:1 on --bg-panel, so it
   reads on its own) and adds the Library header's 22% ring outside it. */
const FIELD =
  "border border-border-strong rounded-md bg-bg-panel " +
  "focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_22%,transparent)]";
/** Gap always; height and padding only when the field draws its own frame. */
const GAP = { sm: "gap-2", md: "gap-2.5", lg: "gap-3" } as const;
const FRAME = { sm: "h-9 pl-3 pr-1.5", md: "h-11 pl-4 pr-2", lg: "h-14 pl-4.5 pr-2.5" } as const;
/** The ×, in proportion to the field: 26 / 30 / 34px with a 10 / 12 / 13px glyph. */
const CLEAR = { sm: ["size-6.5", 10], md: ["size-7.5", 12], lg: ["size-8.5", 13] } as const;
const TEXT = { sm: "text-md", md: "text-base", lg: "text-lg" } as const;
/* The WebKit × is hidden: the field draws its own clear button. */
const INPUT =
  "flex-[1_1_0] w-0 min-w-0 h-full p-0 border-0 bg-transparent text-text outline-none " +
  "focus-visible:outline-none placeholder:text-text-muted " +
  "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none " +
  "[&::-webkit-search-decoration]:hidden [&::-webkit-search-decoration]:appearance-none";

/** Input types that take no typing: "/" on them is free for the shortcut. */
const NON_TEXT_INPUTS = new Set([
  "checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image",
]);

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  if (/^(TEXTAREA|SELECT)$/.test(target.tagName)) return true;
  return /^(textbox|combobox|searchbox)$/.test(target.getAttribute("role") ?? "");
}

/** Whether "/" may move focus to `input`: it can take focus, and the key
 *  didn't come from an open dialog or menu the field is not inside. */
function canTakeShortcut(input: HTMLInputElement | null, target: EventTarget | null): boolean {
  if (!input || !input.isConnected || input.disabled) return false;
  // Hidden (display:none, a closed tab panel): don't eat the key. jsdom has
  // no checkVisibility, so it counts as visible there.
  if (typeof input.checkVisibility === "function" && !input.checkVisibility()) return false;
  if (!(target instanceof Element)) return true;
  const layer = target.closest('[role="dialog"], [aria-modal="true"], [role="menu"]');
  return !layer || layer.contains(input);
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as React.MutableRefObject<T | null>).current = value;
}

/** "/" anywhere outside an editable field focuses the input. */
function useSlashShortcut(
  shortcut: "/" | undefined,
  ref: React.RefObject<HTMLInputElement | null>,
) {
  React.useEffect(() => {
    if (shortcut !== "/") return;
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.defaultPrevented || isEditable(e.target)) return;
      if (!canTakeShortcut(ref.current, e.target)) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener("keydown", onWindowKey);
    return () => window.removeEventListener("keydown", onWindowKey);
  }, [shortcut, ref]);
}

/** The magnifier, or a spinner of the same footprint while loading. */
function LeadingIcon({ loading, size }: { loading: boolean; size: number }) {
  return (
    <span className="inline-flex shrink-0 pointer-events-none" aria-hidden="true">
      {loading ? (
        <span
          className="block rounded-full border-2 border-current border-r-transparent [animation:gs-spin_700ms_linear_infinite] motion-reduce:animate-none motion-reduce:border-r-current motion-reduce:opacity-50"
          style={{ width: size - 2, height: size - 2 }}
        />
      ) : (
        <Icon name="search" size={size} />
      )}
    </span>
  );
}

/** The ×. It keeps focus off itself on press and hands it back to the input. */
function ClearButton({
  size,
  testid,
  onClear,
}: {
  size: "sm" | "md" | "lg";
  testid: string | undefined;
  onClear: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "grid place-items-center shrink-0 rounded-sm bg-bg-subtle text-text-dim hover:bg-bg-soft hover:text-text",
        CLEAR[size][0],
      )}
      aria-label="Clear search"
      data-testid={testid ? `${testid}-clear` : undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClear}
    >
      <Icon name="x" size={CLEAR[size][1]} />
    </button>
  );
}

/** Fires `onDebouncedChange` once typing settles; never for the mount value. */
function useDebouncedEmit(
  value: string,
  onDebouncedChange: ((value: string) => void) | undefined,
  debounceMs: number,
) {
  const latest = React.useRef(onDebouncedChange);
  // Declared before the timer effect, so it has run by the time that one does.
  React.useEffect(() => {
    latest.current = onDebouncedChange;
  });
  const emitted = React.useRef(value);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  React.useEffect(() => {
    if (!latest.current || value === emitted.current) return;
    // Emptied by typing or by the parent: as prompt as the ×.
    if (value === "") {
      emitted.current = "";
      latest.current("");
      return;
    }
    timer.current = setTimeout(() => {
      emitted.current = value;
      latest.current?.(value);
    }, debounceMs);
    return () => clearTimeout(timer.current);
  }, [value, debounceMs]);

  /** Clearing should not wait out the debounce. */
  return React.useCallback(() => {
    clearTimeout(timer.current);
    if (!latest.current || emitted.current === "") return;
    emitted.current = "";
    latest.current("");
  }, []);
}

export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  size = "md",
  variant = "field",
  clearable = true,
  escapeClears = true,
  shortcut,
  onDebouncedChange,
  debounceMs = 200,
  loading = false,
  status,
  trailing,
  landmark = false,
  autoFocus,
  inputRef,
  onKeyDown,
  inputProps,
  testid,
  className,
  style,
}: SearchFieldProps) {
  const ownRef = React.useRef<HTMLInputElement | null>(null);
  const setRef = React.useCallback(
    (el: HTMLInputElement | null) => {
      ownRef.current = el;
      assignRef(inputRef, el);
    },
    [inputRef],
  );
  const emitCleared = useDebouncedEmit(value, onDebouncedChange, debounceMs);

  // The native states make the input immutable; the × and Esc honour them.
  const locked = Boolean(inputProps?.readOnly || inputProps?.disabled);

  const clear = () => {
    onChange("");
    emitCleared();
  };

  useSlashShortcut(shortcut, ownRef);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && escapeClears && !locked && value !== "") {
      e.preventDefault();
      e.stopPropagation();
      clear();
    }
  };

  // A press on the wrapper's own padding (not the input, not a trailing
  // control) focuses the input, as a <label> would — without being one,
  // since a label may not contain the trailing buttons.
  const onWrapperMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    ownRef.current?.focus();
  };

  const iconSize = ICON_SIZE[size];
  const showClear = clearable && !locked && value !== "";

  return (
    <div
      className={cn(
        // Fills a flex row by default (the input's basis is 0, so without
        // this a field in a toolbar shrinks to its icon).
        "flex flex-auto items-center min-w-0 cursor-text text-text-muted",
        "transition-[border-color,box-shadow] duration-[var(--dur-fast)] ease-[var(--ease)] motion-reduce:transition-none",
        GAP[size],
        // `bare`: the host draws the border and fill, and must style its own
        // :focus-within.
        variant === "field" && [FIELD, FRAME[size]],
        className,
      )}
      style={style}
      role={landmark ? "search" : undefined}
      onMouseDown={onWrapperMouseDown}
    >
      <LeadingIcon loading={loading} size={iconSize} />
      <input
        {...inputProps}
        ref={setRef}
        type="search"
        className={cn(INPUT, TEXT[size])}
        data-testid={testid}
        aria-label={label}
        aria-busy={loading || undefined}
        aria-keyshortcuts={shortcut}
        autoComplete={inputProps?.autoComplete ?? "off"}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {trailing != null && <div className="flex items-center gap-0.5 shrink-0">{trailing}</div>}
      {showClear && (
        <ClearButton
          size={size}
          testid={testid}
          onClear={() => {
            clear();
            ownRef.current?.focus();
          }}
        />
      )}
      {shortcut && !showClear && (
        <kbd
          className="grid place-items-center shrink-0 min-w-[22px] h-[22px] mr-1 border border-border-strong rounded-xs font-sans text-xs font-medium leading-none tabular-nums text-text-muted"
          aria-hidden="true" title={`Press ${shortcut} to search`}>
          {shortcut}
        </kbd>
      )}
      {status !== undefined && (
        <span className="sr-only" role="status">
          {status}
        </span>
      )}
    </div>
  );
}
