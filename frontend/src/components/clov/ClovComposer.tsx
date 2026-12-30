"use client";
/** Where a question is written, and what Clov will read to answer it. */
import React from "react";

import { cn } from "@/lib/cn";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "../ui/Menu";
import { Glyph } from "../workspace/icons";
import { ClovChats } from "./ClovChats";
import type { ClovSources, ClovTab } from "./useClovSources";

const SMALL = "size-6 shrink-0 grid place-items-center border-0 rounded-sm bg-transparent text-ink-600 cursor-pointer hover:bg-bg-subtle hover:text-ink-800";
const CHIP = "min-w-0 h-7 inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg-subtle text-sm font-semibold text-ink-600";

const nameOf = (tab: ClovTab) => (tab.view === "notes" ? `Notes: ${tab.name}` : tab.name);

/** Which saved chat this is, and how to be in another. */
export interface ClovChatControls {
  current: string | null;
  onOpen: (chatId: string) => void;
  /** Start over; absent when there is nothing to leave. */
  onNew?: () => void;
  onGone: () => void;
}

function Reads({ sources, chats: { onNew, ...chats } }: { sources: ClovSources; chats: ClovChatControls }) {
  const { chosen, others, full } = sources;
  return (
    <div className="flex items-center gap-1.5" data-testid="clov-reads">
      <ul aria-label="Clov reads" className="flex-1 min-w-0 m-0 p-0 list-none flex items-center gap-1.5">
        {chosen.length === 0 && <li className={cn(CHIP, "px-2")}><Glyph of="library" />Your Library</li>}
        {chosen.map(tab => (
          <li key={tab.id} className={cn(CHIP, "pl-2 pr-0.5 shrink")} title={nameOf(tab)}>
            <Glyph of={tab.view} />
            <span className="truncate">{nameOf(tab)}</span>
            <button type="button" className={SMALL} aria-label={`Leave out ${nameOf(tab)}`} onClick={() => sources.leaveOut(tab.id)}>
              <Glyph of="close" size={12} />
            </button>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className={SMALL} disabled={full} title={full ? "Clov reads up to four at once" : "Add an open document"} aria-label="Add an open document" data-testid="clov-add">
              <Glyph of="plus" />
            </button>
          </MenuTrigger>
          <MenuContent label="Add an open document" align="end" side="top" width="w-64">
            {others.map(tab => (
              <MenuItem key={tab.id} onSelect={() => sources.add(tab.id)}>
                <Glyph of={tab.view} />
                <span className="truncate">{nameOf(tab)}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
      {onNew && (
        <button type="button" onClick={onNew} className="h-7 px-2 shrink-0 border-0 rounded-sm bg-transparent text-sm font-semibold text-ink-600 cursor-pointer hover:bg-bg-subtle hover:text-ink-800">
          New Chat
        </button>
      )}
      <ClovChats {...chats} className={SMALL} />
    </div>
  );
}

export function ClovComposer({ inputRef, value, onChange, quote, onUnquote, busy, sources, onSend, chats }: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  quote: string | null;
  onUnquote: () => void;
  busy: boolean;
  sources: ClovSources;
  onSend: () => void;
  chats: ClovChatControls;
}) {
  const ready = !!value.trim() && !busy;
  return (
    <div className="pointer-events-auto flex-1 min-w-0 p-1.5 flex flex-col gap-1.5 border border-border-strong rounded-lg bg-bg-panel shadow-md">
      <Reads sources={sources} chats={chats} />
      {quote && (
        <div className="flex items-start gap-2 py-2 px-2.5 rounded-md bg-ink-50">
          <span className="flex-1 min-w-0 font-serif text-base italic text-ink-600 line-clamp-2">“{quote}”</span>
          <button type="button" className={SMALL} onClick={onUnquote} aria-label="Remove selected text"><Glyph of="close" size={12} /></button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={inputRef}
          data-testid="clov-input"
          value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); }
          }}
          rows={1}
          placeholder={quote ? "Ask about the selected text…" : "Ask Clov…"}
          aria-label="Ask Clov"
          className="flex-1 min-w-0 resize-none border-0 outline-none bg-transparent [font-family:inherit] text-base leading-[1.5] text-ink-800 py-1.5 px-2 max-h-35 field-sizing-content"
        />
        <button
          type="button"
          onClick={onSend}
          aria-label="Send"
          aria-disabled={!ready}
          data-testid="clov-send"
          className={cn("size-9 shrink-0 grid place-items-center border-0 rounded-md text-sidenav-fg cursor-pointer", ready ? "bg-brand-forest" : "bg-sap-200")}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
