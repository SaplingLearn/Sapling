"use client";
/**
 * The two things a link in the notes shows: the panel that makes or edits
 * one, and the card that hovering one brings up. `useNoteLinks` decides when
 * and where; both sit in the box around the editor, so they scroll with it.
 */
import React from "react";

import { shownAddress } from "@/lib/notes/links";
import type { LinkCardState, LinkPanelState, NoteLinks } from "./useNoteLinks";

const FIELD = "w-full h-9 py-0 px-2.5 rounded-sm border border-border-strong bg-bg text-ink-800 [font-family:inherit] text-base outline-none focus:border-c-sky aria-invalid:border-err";
const LABEL = "block mb-1 text-sm font-semibold text-text-muted";
const QUIET = "sapHoverWarmerInk h-8 flex items-center gap-1.5 py-0 px-2 border-0 rounded-sm [background:transparent] text-text-dim [font-family:inherit] text-md font-semibold cursor-pointer";

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const GLOBE = "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M2 8h12M8 2c2 1.8 2.6 3.8 2.6 6S10 12.2 8 14M8 2C6 3.8 5.4 5.8 5.4 8S6 12.2 8 14";
const COPY = "M6 5.5h6.5V13H6zM3.5 10.5V3H10";
const TRASH = "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5";

export function LinkPopover({ links, onCopied, readOnly }: {
  links: NoteLinks;
  onCopied: (ok: boolean) => void;
  readOnly: boolean;
}) {
  if (links.panel) return <LinkPanel key={links.panel.id} panel={links.panel} links={links} />;
  if (links.card) return <LinkCard card={links.card} links={links} onCopied={onCopied} readOnly={readOnly} />;
  return null;
}

function LinkPanel({ panel, links }: { panel: LinkPanelState; links: NoteLinks }) {
  const { close, apply, remove } = links;
  const [url, setUrl] = React.useState(panel.href);
  const [text, setText] = React.useState(panel.text);
  const [invalid, setInvalid] = React.useState(false);
  const boxRef = React.useRef<HTMLFormElement>(null);
  const urlRef = React.useRef<HTMLInputElement>(null);
  const errorId = React.useId();

  React.useEffect(() => {
    urlRef.current?.focus({ preventScroll: true });
    urlRef.current?.select();
    // Opened on the last visible line, it would start below the fold.
    boxRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  React.useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [close]);

  return (
    <form
      ref={boxRef}
      role="dialog"
      aria-label={panel.editing ? "Edit link" : "Add link"}
      data-testid="notes-link-popover"
      noValidate
      onSubmit={e => {
        e.preventDefault();
        if (!apply(url, text)) { setInvalid(true); urlRef.current?.focus(); }
      }}
      onKeyDown={e => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      }}
      className="absolute z-9 mt-1.5 mb-3 w-80 p-3 flex flex-col gap-3 rounded-md bg-bg-panel border border-border shadow-lg"
      style={{ left: panel.x, top: panel.y }}
    >
      <label>
        <span className={LABEL}>Link</span>
        <input
          ref={urlRef}
          value={url}
          onChange={e => { setUrl(e.target.value); setInvalid(false); }}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste a link"
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
          data-testid="notes-link-url"
          className={FIELD}
        />
        <span id={errorId} role="status" className="block text-sm text-err">
          {invalid && "Enter a web or email address, like example.com"}
        </span>
      </label>
      {panel.asksText && (
        <label>
          <span className={LABEL}>Text</span>
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            autoComplete="off"
            placeholder="Same as the link"
            data-testid="notes-link-text"
            className={FIELD}
          />
        </label>
      )}
      <div className="flex items-center justify-between">
        {panel.editing ? (
          <button type="button" onClick={remove} data-testid="notes-link-remove" className={QUIET}>
            <Icon d={TRASH} />
            Remove link
          </button>
        ) : <span />}
        <button
          type="submit"
          disabled={!url.trim()}
          data-testid="notes-link-apply"
          className="sapHoverForest h-8 py-0 px-3 border-0 rounded-sm bg-brand-forest text-sidenav-fg [font-family:inherit] text-md font-bold cursor-pointer disabled:bg-bg-subtle disabled:text-ink-400 disabled:cursor-default"
        >{panel.editing ? "Save" : "Add link"}</button>
      </div>
    </form>
  );
}

function LinkCard({ card, links, onCopied, readOnly }: {
  card: LinkCardState; links: NoteLinks; onCopied: (ok: boolean) => void; readOnly: boolean;
}) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(card.href); onCopied(true); } catch { onCopied(false); }
    links.dropCard();
  };
  return (
    <div
      onMouseDown={e => e.preventDefault()}
      onMouseEnter={links.holdCard}
      onMouseLeave={links.hideSoon}
      data-testid="notes-link-card"
      className="absolute z-9 mt-1 max-w-80 py-0.75 pl-3 pr-1 flex items-center gap-1 rounded-md bg-bg-panel border border-border shadow-md text-text-muted"
      style={{ left: card.x, top: card.y }}
    >
      <Icon d={GLOBE} />
      <span title={card.href} className="min-w-0 mx-1 truncate text-md text-text-dim">{shownAddress(card.href)}</span>
      <button type="button" onClick={() => void copy()} aria-label="Copy link" title="Copy link" data-testid="notes-link-copy" className={QUIET}>
        <Icon d={COPY} />
      </button>
      {!readOnly && (
        <button type="button" onClick={links.editHovered} data-testid="notes-link-edit" className={QUIET}>Edit</button>
      )}
    </div>
  );
}
