"use client";
/** One turn of the conversation. Solid, with nothing around it: the page shows
 *  between the turns, and can be clicked there. */
import React from "react";

import { cn } from "@/lib/cn";

import type { ClovLink } from "@/lib/clovApi";

import { Button } from "../ui/Button";
import { CrisisSupportCard } from "../safety/CrisisSupportCard";
import { Glyph } from "../workspace/icons";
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

export function ClovBubble({ m, about, onInsert, target, onShow }: {
  m: ClovMessage;
  /** Said under a question when it is not about the same as the one before. */
  about?: string;
  /** Put the reply into `target`; absent when no notes are on the page. */
  onInsert?: (m: ClovMessage) => void;
  target?: string;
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
          {canAct(m) && (
            <div className="flex gap-1.5 -ml-1.5">
              {onInsert && (
                <Button size="sm" variant="ghost" title={target && `Goes into your notes on ${target}`} onClick={() => onInsert(m)}>
                  {m.rewriteOn ? "Replace Selection" : "Add to Notes"}
                </Button>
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
