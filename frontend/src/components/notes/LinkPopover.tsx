"use client";
/**
 * The link widget: a small panel that collects a URL for the captured
 * selection.
 *
 * It replaces `window.prompt`, which was wrong three ways — it is the
 * browser's chrome rather than Sapling's, it blocks the page, and dismissing
 * it collapses the very selection the link is supposed to wrap.
 *
 * `onMouseDown` is swallowed on the panel for the same reason the selection
 * bubble swallows it: pressing anything in here must not move focus out of
 * the editor and lose the range. The input is the one exception — it *has* to
 * take focus — which is why the editor's range is captured before this opens
 * and restored by `exec` when Apply runs.
 */
import React from "react";

export interface LinkPopoverProps {
  /**
   * Where to sit and what to show, or null when the widget is closed. It
   * takes its own open guard — the way MathPalette does — so the page can
   * render it unconditionally.
   */
  anchor: LinkAnchor | null;
  onApply: (url: string) => void;
  onRemove: () => void;
  onCancel: () => void;
}

export interface LinkAnchor { x: number; y: number; href: string; editing: boolean }

/**
 * Where the popover sits for the live selection, and whether that selection
 * is already inside a link. Returns null when there is nothing to anchor to.
 *
 * It lives here rather than in `Notes` because it is the widget's own
 * geometry, and because keeping it out of that component keeps it under the
 * complexity ratchet.
 */
export function linkAnchorAt(section: HTMLElement | null): LinkAnchor | null {
  const sel = window.getSelection();
  if (!section || !sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  const box = section.getBoundingClientRect();
  const node = sel.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const anchorEl = el?.closest("a");
  return {
    // Clamped the way the selection bubble is, so the panel never hangs off
    // either edge of the column.
    x: Math.min(Math.max(r.left + r.width / 2 - box.left, 230), box.width - 230),
    y: Math.max(r.top - box.top - 52, 70),
    href: anchorEl?.getAttribute("href") ?? "",
    editing: !!anchorEl,
  };
}

export function LinkPopover({ anchor, onApply, onRemove, onCancel }: LinkPopoverProps) {
  if (!anchor) return null;
  return (
    <LinkPanel
      key={`${anchor.x},${anchor.y},${anchor.href}`}
      anchor={anchor} onApply={onApply} onRemove={onRemove} onCancel={onCancel}
    />
  );
}

/** Keyed on the anchor so each opening starts with a fresh input value. */
function LinkPanel({ anchor, onApply, onRemove, onCancel }: LinkPopoverProps & { anchor: LinkAnchor }) {
  const { x, y, href: initial, editing } = anchor;
  const [url, setUrl] = React.useState(initial);
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Open with the caret in the box and any existing href selected, so typing
  // replaces it the way an address bar does.
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const submit = () => {
    const next = url.trim();
    if (next) onApply(next);
  };

  return (
    <div
      onMouseDown={e => {
        // Let the input keep its own mouse handling; swallow everywhere else.
        if (e.target !== inputRef.current) e.preventDefault();
      }}
      role="dialog"
      aria-label={editing ? "Edit link" : "Add link"}
      data-testid="notes-link-popover"
      className="absolute [transform:translateX(-50%)] z-9 flex items-center gap-1.5 p-1.5 rounded-[12px] bg-bg-panel border border-[rgba(42,39,31,0.14)] [box-shadow:0_14px_36px_rgba(25,37,11,0.18)]"
      style={{ left: x, top: y }}
    >
      <input
        ref={inputRef}
        value={url}
        onChange={e => setUrl(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); submit(); }
          if (e.key === "Escape") { e.preventDefault(); onCancel(); }
        }}
        type="url"
        inputMode="url"
        spellCheck={false}
        placeholder="Paste or type a link"
        aria-label="Link URL"
        data-testid="notes-link-url"
        className="w-62 h-8.5 py-0 px-2.5 rounded-[9px] border border-[rgba(42,39,31,0.14)] bg-bg text-ink-800 [font-family:inherit] text-base outline-none focus:border-brand-forest"
      />
      <button
        onClick={submit}
        disabled={!url.trim()}
        data-testid="notes-link-apply"
        className="sapHoverForest h-8.5 py-0 px-3 border-0 rounded-[9px] bg-brand-forest text-sidenav-fg [font-family:inherit] text-base font-bold cursor-pointer disabled:bg-bg-subtle disabled:text-ink-400 disabled:cursor-default"
      >{editing ? "Update" : "Add"}</button>
      {editing && (
        <button
          onClick={onRemove}
          title="Remove link"
          data-testid="notes-link-remove"
          className="sapHoverWarmerInk h-8.5 py-0 px-2.5 border-0 rounded-[9px] [background:transparent] text-text-muted [font-family:inherit] text-base font-semibold cursor-pointer"
        >Remove</button>
      )}
      <button
        onClick={onCancel}
        aria-label="Cancel"
        title="Cancel"
        data-testid="notes-link-cancel"
        className="sapHoverWarmerInk w-8.5 h-8.5 grid place-items-center border-0 rounded-[9px] [background:transparent] text-text-muted cursor-pointer"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          <path d="M3 3l8 8M11 3l-8 8" />
        </svg>
      </button>
    </div>
  );
}
