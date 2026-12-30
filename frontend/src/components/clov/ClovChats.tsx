"use client";
/** Past chats behind a clock: open one, and rename or delete the one open. */
import React from "react";

import { useUser } from "@/context/UserContext";
import { deleteClovChat, listClovChats, renameClovChat, type ClovChat } from "@/lib/clovApi";

import Dialog from "../Dialog";
import { useToast } from "../ToastProvider";
import { Button } from "../ui/Button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui/Menu";
import { Glyph } from "../workspace/icons";

const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function ClovChats({ current, className, onOpen, onGone }: {
  current: string | null;
  className: string;
  onOpen: (chatId: string) => void;
  /** The open chat was deleted. */
  onGone: () => void;
}) {
  const { userId } = useUser();
  const toast = useToast();
  /** null: being read. */
  const [chats, setChats] = React.useState<ClovChat[] | null>(null);
  const [asks, setAsks] = React.useState<{ about: "rename" | "delete"; chat: ClovChat } | null>(null);
  const [name, setName] = React.useState("");
  const nameRef = React.useRef<HTMLInputElement>(null);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const open = chats?.find(chat => chat.id === current);

  const load = () => {
    setChats(null);
    listClovChats(userId).then(res => setChats(res.chats)).catch(err => {
      console.error("clov chats failed", err);
      setChats([]);
      toast.error("Your past chats could not be loaded. Try again in a moment.");
    });
  };
  const act = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!asks) return;
    const { about, chat } = asks;
    try {
      if (about === "delete") { await deleteClovChat(chat.id, userId); onGone(); }
      else if (name.trim()) await renameClovChat(chat.id, userId, name.trim());
      setAsks(null);
    } catch (err) {
      console.error("clov chat change failed", err);
      toast.error(about === "delete" ? "This chat could not be deleted." : "This chat could not be renamed.");
    }
  };

  return (
    <>
      <Menu onOpenChange={shown => { if (shown) load(); }}>
        <MenuTrigger asChild>
          <button type="button" className={className} title="Past chats" aria-label="Past chats" data-testid="clov-chats">
            <Glyph of="clock" />
          </button>
        </MenuTrigger>
        <MenuContent label="Past chats" align="end" side="top" width="w-72" className="max-h-96 overflow-y-auto">
          {open && (
            <>
              <MenuItem onSelect={() => { setName(open.title); setAsks({ about: "rename", chat: open }); }}>Rename This Chat</MenuItem>
              <MenuItem onSelect={() => setAsks({ about: "delete", chat: open })}>Delete This Chat</MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuLabel>{chats === null ? "Loading" : chats.length ? "Past Chats" : "No past chats yet"}</MenuLabel>
          {chats?.map(chat => (
            <MenuItem key={chat.id} disabled={chat.id === current} onSelect={() => onOpen(chat.id)}>
              <span className="flex-1 min-w-0 truncate">{chat.title}</span>
              <span className="shrink-0 text-sm text-text-muted">{DAY.format(new Date(chat.updated_at))}</span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {asks && (
        <Dialog
          open size="sm" onClose={() => setAsks(null)}
          initialFocusRef={asks.about === "rename" ? nameRef : cancelRef}
          title={asks.about === "rename" ? "Rename this chat" : "Delete this chat?"}
        >
          <form onSubmit={act}>
            {asks.about === "rename" ? (
              <input
                ref={nameRef} value={name} onChange={e => setName(e.target.value)} maxLength={120} aria-label="Chat name"
                className="w-full h-11 px-3 mb-5 border border-border-strong rounded-md bg-bg-panel text-base text-text"
              />
            ) : (
              <p className="mt-0 mb-5 text-base text-ink-600">“{asks.chat.title}” will be gone for good. Your documents and notes stay.</p>
            )}
            <div className="flex justify-end gap-2">
              <Button ref={cancelRef} variant="ghost" onClick={() => setAsks(null)}>Cancel</Button>
              <Button type="submit" data-testid="clov-chat-confirm">{asks.about === "rename" ? "Rename" : "Delete Chat"}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
