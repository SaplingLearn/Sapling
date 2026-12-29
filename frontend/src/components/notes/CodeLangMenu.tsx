"use client";
/**
 * The language menu of a note's code block. Its button is part of the note
 * (`codeBarHtml`); the menu is Sapling's own, opened over that button from
 * beside the editor, so none of it is saved.
 */
import React from "react";

import { setCodeLang } from "@/lib/notes/codeEditors";
import { CODE_LANGS, normaliseLang } from "@/lib/notes/codeHighlight";
import { useLatest } from "@/lib/notes/useLatest";
import { Icon } from "../Icon";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "../ui/Menu";

interface Open { btn: HTMLElement; blk: HTMLElement; at: React.CSSProperties }

export interface CodeLangState {
  open: Open | null;
  /** Open the menu of a language button, or close it if it is open. */
  toggle: (btn: HTMLElement) => void;
  close: () => void;
  pick: (lang: string) => void;
}

export function useCodeLangMenu(input: {
  boxRef: React.RefObject<HTMLElement | null>;
  readOnly: boolean;
  onChange: () => void;
}): CodeLangState {
  const latest = useLatest(input);
  const [open, setOpen] = React.useState<Open | null>(null);
  const btn = open?.btn;

  React.useEffect(() => {
    if (!btn) return;
    btn.setAttribute("aria-expanded", "true");
    return () => btn.removeAttribute("aria-expanded");
  }, [btn]);

  const close = React.useCallback(() => setOpen(null), []);
  const toggle = React.useCallback((next: HTMLElement) => {
    const box = latest.current.boxRef.current;
    const blk = next.closest<HTMLElement>(".blk");
    if (latest.current.readOnly || !box || !blk) return;
    const [o, b] = [box.getBoundingClientRect(), next.getBoundingClientRect()];
    const at = { left: b.left - o.left, top: b.top - o.top, width: b.width, height: b.height };
    setOpen(was => (was?.btn === next ? null : { btn: next, blk, at }));
  }, [latest]);
  const pick = React.useCallback((lang: string) => {
    if (!open?.blk.isConnected) return;
    setCodeLang(open.blk, lang);
    latest.current.onChange();
  }, [open, latest]);

  return { open, toggle, close, pick };
}

/** Open on the language in use, in the middle of the list when it scrolls. */
function showChosen(e: Event): void {
  e.preventDefault();
  const chosen = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[aria-checked="true"]');
  const list = chosen?.parentElement;
  if (!chosen || !list) return;
  chosen.focus({ preventScroll: true });
  list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
}

export function CodeLangMenu({ menu: { open, close, pick } }: { menu: CodeLangState }) {
  /** A press elsewhere has already moved the focus where it was wanted. */
  const pressedOutside = React.useRef(false);
  if (!open) return null;
  const { btn, blk, at } = open;
  const item = (l: typeof CODE_LANGS[number]) => (
    <MenuRadioItem key={l.id} value={l.id} check={<Icon name="check" size={14} />} className="min-h-9">
      {l.label}
    </MenuRadioItem>
  );
  return (
    <Menu open onOpenChange={next => { if (!next) close(); }}>
      <MenuTrigger asChild>
        <span aria-hidden="true" className="absolute pointer-events-none" style={at} />
      </MenuTrigger>
      <MenuContent
        label="Code language"
        width="w-48"
        className="max-h-(--radix-dropdown-menu-content-available-height)"
        {...({ onOpenAutoFocus: showChosen } as object)}
        // The button itself closes the menu; it must not close and reopen it.
        onInteractOutside={e => {
          if (btn.contains(e.target as Node)) e.preventDefault();
          else pressedOutside.current = true;
        }}
        onCloseAutoFocus={e => {
          e.preventDefault();
          if (!pressedOutside.current) btn.focus({ preventScroll: true });
          pressedOutside.current = false;
        }}
      >
        <MenuRadioGroup
          value={normaliseLang(blk.dataset.lang)}
          onValueChange={pick}
          className="relative flex flex-col gap-0.5 min-h-0 max-h-80 overflow-y-auto"
        >
          {item(CODE_LANGS[0])}
          <MenuSeparator className="shrink-0" />
          {CODE_LANGS.slice(1).map(item)}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
