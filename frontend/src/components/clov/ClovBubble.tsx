"use client";
/** One turn of the conversation. Solid, with nothing around it: the page shows
 *  between the turns, and can be clicked there. */
import React from "react";

import { cn } from "@/lib/cn";

import type { ClovLink } from "@/lib/clovApi";
import type { ClovBlock } from "@/lib/notes/clovBlocks";

import { Button } from "../ui/Button";
import { CrisisSupportCard } from "../safety/CrisisSupportCard";
import { Glyph } from "../workspace/icons";
import { ClovBlockPreview } from "./ClovBlockPreview";
import type { ClovPage, Point } from "./clovDesk";
import type { Carry } from "./useCarry";
import { canAct, type ClovAbout, type ClovMessage } from "./useClovThread";

const SURFACE = "pointer-events-auto max-w-full border rounded-lg text-base wrap-break-word";
/** Clov's words. */
export const ANSWER = cn(SURFACE, "self-start bg-bg-panel border-border shadow-md text-ink-800");
const ARRIVE = "[animation:sapSlideUp_var(--dur)_var(--ease)_both]";

/** "Lecture 4 and your notes on it" */
export function aboutLine(about: ClovAbout[]): string {
  const has = (name: string, view: ClovAbout["view"]) => about.some(a => a.name === name && a.view === view);
  const names = about.flatMap(({ name, view }) => {
    if (view === "library") return "your Library";
    if (view === "original") return has(name, "notes") ? `${name} and your notes on it` : name;
    return has(name, "original") ? [] : `your notes on ${name}`;
  });
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The three bouncing dots shown while a reply is on its way. */
export function Typing() {
  return (
    <span className="inline-flex gap-1" role="img" aria-label="Clov is thinking">
      {[0, 1, 2].map(i => (
        <span key={i} className="size-1.5 rounded-full bg-brand-forest-bright" style={{ animation: `sapDot calc(var(--dur-slower) * 2) calc(var(--dur-fast) * ${i}) infinite ease-in-out` }} />
      ))}
    </span>
  );
}

/** "Show me where": each goes to the words in the document. */
function Links({ links, onShow }: { links: ClovLink[]; onShow: (link: ClovLink) => void }) {
  return (
    <ul aria-label="From your documents" className="m-0 p-0 list-none flex flex-col gap-1">
      {links.map(link => (
        <li key={link.document_id + link.quote}>
          <button
            type="button" data-testid="clov-link" title={`Show this in ${link.name}`} onClick={() => onShow(link)}
            className="w-full min-h-7 py-1 px-2 flex items-start gap-1.5 border-0 rounded-sm bg-leaf-50 text-sm text-brand-forest text-left [font-family:inherit] cursor-pointer hover:bg-sap-100"
          >
            <span className="mt-0.5"><Glyph of="original" size={12} /></span>
            <span className="line-clamp-2"><span className="sr-only">Show in {link.name}: </span>“{link.quote}”</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Click: below the caret. Drag: anywhere in notes on the screen. */
function Add({ label, page, carry, put }: {
  label: string; page: ClovPage; carry: Carry | null; put: (page: ClovPage, at?: Point) => void;
}) {
  return (
    <Button
      size="sm" variant="ghost" onClick={() => put(page)}
      onPointerDown={carry ? e => carry(e, put) : undefined}
      onDragStart={e => e.preventDefault()}
      title={carry ? `Click to add to your notes on ${page.name}, or drag to a place in them` : `Goes into your notes on ${page.name}`}
      className={carry ? "touch-none cursor-grab active:cursor-grabbing" : undefined}
    >
      {carry && <Glyph of="grip" size={12} />}
      {label}
    </Button>
  );
}

const putBlock = (block: ClovBlock) => (page: ClovPage, at?: Point) => page.insertBlock?.(block, at);

/** The suggestions are in the notes, where each has its own buttons. */
function Changes({ count, onSettle }: { count: number; onSettle: (accept: boolean) => void }) {
  return (
    <div data-testid="clov-changes" className="flex flex-wrap items-center gap-1.5">
      <span className="text-sm text-ink-600 mr-1">{count === 1 ? "1 change waits in your notes" : `${count} changes wait in your notes`}</span>
      <Button size="sm" onClick={() => onSettle(true)}>{count === 1 ? "Accept" : "Accept All"}</Button>
      <Button size="sm" variant="ghost" onClick={() => onSettle(false)}>{count === 1 ? "Reject" : "Reject All"}</Button>
    </div>
  );
}

export function ClovBubble({ m, about, into, carry, waiting = 0, onSettle, onShow }: {
  m: ClovMessage;
  /** Said under a question when it is not about the same as the one before. */
  about?: string;
  /** The notes the reply can go into; absent when none are on the screen. */
  into?: ClovPage;
  /** Null: it cannot be dragged there. */
  carry: Carry | null;
  /** How many of its changes the student has still to decide on. */
  waiting?: number;
  onSettle: (accept: boolean) => void;
  /** Go to the words an answer rests on; absent where originals cannot be opened. */
  onShow?: (link: ClovLink) => void;
}) {
  const [copied, setCopied] = React.useState(false);
  if (m.role === "user") {
    return (
      <div className={cn(SURFACE, ARRIVE, "self-end max-w-[86%] py-2.5 px-3.5 bg-leaf-50 border-sap-200 shadow-sm text-ink-800 flex flex-col gap-1.5")}>
        {m.quote && <span className="pl-2.5 border-l-3 border-l-sap-300 font-serif italic text-ink-600 line-clamp-3">“{m.quote}”</span>}
        <span className="whitespace-pre-wrap text-pretty">{m.text}</span>
        {about && <span className="text-sm text-ink-600 line-clamp-2">About {about}</span>}
      </div>
    );
  }
  return (
    <>
      {/* Sapling speaking, not Clov: a card of its own, above any reply. */}
      {m.crisisSupport && <div className="pointer-events-auto self-stretch rounded-lg bg-bg-panel shadow-md"><CrisisSupportCard support={m.crisisSupport} /></div>}
      {m.text && (
        <div className={cn(ANSWER, ARRIVE, "py-3 px-4 flex flex-col gap-2.5")} data-testid="clov-answer">
          <span className="leading-[1.6] whitespace-pre-wrap text-pretty">{m.text}</span>
          {onShow && !!m.links?.length && <Links links={m.links} onShow={onShow} />}
          {waiting > 0 && <Changes count={waiting} onSettle={onSettle} />}
          {m.blocks?.map((block, i) => (
            <ClovBlockPreview key={i} block={block}>
              {into?.insertBlock && <span className="flex -ml-1.5"><Add label="Add to Notes" page={into} carry={carry} put={putBlock(block)} /></span>}
            </ClovBlockPreview>
          ))}
          {canAct(m) && (
            <div className="flex gap-1.5 -ml-1.5">
              {/* What it made, or changed, is what goes in the notes. */}
              {into?.insert && !m.blocks?.length && !m.edits?.length && (
                <Add
                  label={m.rewriteOn ? "Replace Selection" : "Add to Notes"} page={into}
                  carry={m.rewriteOn ? null : carry} put={(page, at) => page.insert?.(m, at)}
                />
              )}
              <Button
                size="sm" variant="ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(m.text);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >{copied ? "Copied" : "Copy"}</Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
