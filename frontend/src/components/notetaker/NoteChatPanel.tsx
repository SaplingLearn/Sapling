"use client";
/**
 * The notetaker's "Quick questions" chat about the open note
 * (app/(shell)/notetaker/page.tsx mounts it, keyed per note). Moved out of the
 * page unchanged.
 */
import React from "react";
import { Icon } from "@/components/Icon";
import { noteChat } from "@/lib/api";
import { CHAT_MESSAGE_MAX } from "@/lib/inputLimits";
import { CrisisSupportCard } from "@/components/safety/CrisisSupportCard";
import { crisisSupportIn, crisisSupportInError, type CrisisSupport } from "@/lib/crisisSupport";
import { cn } from "@/lib/cn";

type ChatMessage = { role: "user" | "ai"; text: string; crisis?: CrisisSupport };

export function AIChatPanel({ noteId, userId }: { noteId: string; userId: string }) {
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Stale-reply guard (#768). The parent keys this panel on the note id, so a
  // note switch mounts a fresh thread; this ref additionally pins which note a
  // reply belongs to, and is cleared on unmount / note change, so a reply (or
  // failure) for a note that is no longer showing is dropped, never appended
  // to another note's thread.
  const currentNoteRef = React.useRef<string | null>(noteId);
  React.useEffect(() => {
    currentNoteRef.current = noteId;
    return () => {
      currentNoteRef.current = null;
    };
  }, [noteId]);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, error]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending || !userId) return;
    const sentFor = noteId;
    setMessages((prev) => [...prev, { role: "user", text }]);
    setInput("");
    setError(null);
    setSending(true);
    try {
      const res = await noteChat(sentFor, userId, text);
      if (currentNoteRef.current !== sentFor) return;
      // docs/safety/crisis-support.md: the card instead of a reply (a typed
      // crisis message), or beside the reply (the note itself matched).
      const crisis = crisisSupportIn(res);
      const reply: ChatMessage = { role: "ai", text: res.reply };
      setMessages((prev) => [
        ...prev,
        ...(crisis ? [{ role: "ai" as const, text: "", crisis }] : []),
        ...(!crisis || res.crisis_support_alongside ? [reply] : []),
      ]);
    } catch (e) {
      console.error("Chat failed", e);
      if (currentNoteRef.current !== sentFor) return;
      const crisis = crisisSupportInError(e);
      // An error state, not a fake AI reply: take the unanswered question back
      // out of the thread and return it to the composer so it can be resent.
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const kept = last && last.role === "user" && last.text === text ? prev.slice(0, -1) : prev;
        return crisis ? [...kept, { role: "ai", text: "", crisis }] : kept;
      });
      setInput((cur) => (cur ? cur : text));
      setError("Sorry — something went wrong. Try again?");
    } finally {
      if (currentNoteRef.current === sentFor) setSending(false);
    }
  };

  return (
    <aside
      className="flex flex-col h-full bg-bg-panel border border-border rounded-lg shadow-sm overflow-hidden"
    >
      <div
        className="py-3.5 px-4 border-b border-b-border flex items-center gap-2"
      >
        <Icon name="sparkle" size={13} />
        <span className="label-micro">Quick questions</span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto py-3.5 px-4 flex flex-col gap-2.5"
      >
        {messages.length === 0 ? (
          <div
            className="text-sm text-text-muted leading-[1.6]"
          >
            Ask Sapling anything about what you&apos;re writing — clarify a concept,
            check a definition, or surface related ideas.
          </div>
        ) : (
          messages.map((m, i) => m.crisis ? (
            <CrisisSupportCard key={i} support={m.crisis} />
          ) : (
            <div
              key={i}
              className={cn("max-w-[85%] py-2 px-2.75 rounded-md text-md leading-[1.5] whitespace-pre-wrap", m.role === "user" ? "self-end" : "self-start", m.role === "user" ? "bg-accent-soft" : "bg-bg-subtle", m.role === "user" ? "text-accent" : "text-text")}
            >
              {m.text}
            </div>
          ))
        )}
        {sending && (
          <div
            className="self-start text-sm text-text-muted italic"
          >
            Sapling is thinking…
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="self-stretch flex items-center gap-1.5 py-2 px-2.75 rounded-md border border-state-struggle text-state-struggle text-sm leading-[1.5]"
          >
            <Icon name="x" size={11} />
            {error}
          </div>
        )}
      </div>

      <div
        className="p-2.5 border-t border-t-border flex gap-1.5"
      >
        <input
          value={input}
          maxLength={CHAT_MESSAGE_MAX}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask a quick question…"
          disabled={sending}
          className="flex-1 min-w-0 py-2 px-2.5 text-md font-sans bg-bg-input border border-border rounded-sm text-text"
        />
        <button
          type="button"
          onClick={send}
          className="btn btn--sm btn--primary shrink-0"
          disabled={!input.trim() || sending}
        >
          <Icon name="bolt" size={12} />
        </button>
      </div>
    </aside>
  );
}
