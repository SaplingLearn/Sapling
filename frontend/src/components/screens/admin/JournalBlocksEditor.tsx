"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { BLOCK_LABELS, LIMITS, newBlock, type BlockDraft, type BlockKind } from "./journalDraft";

/**
 * Admin → Journal: the body of an article as an ordered list of blocks. A
 * body is typed blocks, never markup (backend models/journal.py), so there is
 * one small form per block: a heading, a paragraph, a list (one item per
 * line) or an image (a site path, alt text, an optional caption). Blocks can
 * be added, removed and moved up or down.
 */

const KINDS: BlockKind[] = ["h2", "p", "ul", "img"];
const LABEL = "text-sm text-text-dim";
const HINT = "text-sm text-text-muted";

type Patch = Partial<Omit<BlockDraft, "key" | "t">>;

function BlockFields({ block, n, onPatch }: { block: BlockDraft; n: number; onPatch: (patch: Patch) => void }) {
  const id = `admin-journal-block-${n}`;
  if (block.t === "img") {
    return (
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Image path</span>
          <input className={cn(fieldClass, "font-code")} value={block.src} maxLength={LIMITS.src}
            placeholder="/journal/dashboard-2026-12.webp" onChange={(e) => onPatch({ src: e.target.value })}
            data-testid={`${id}-src`} />
          <span className={HINT}>
            A file under frontend/public, added by a pull request. It is drawn at the article&apos;s width, 16 by 10.
          </span>
        </label>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Alt text (what the image shows)</span>
          <textarea className={cn(fieldClass, "resize-y")} rows={2} value={block.alt} maxLength={LIMITS.alt}
            onChange={(e) => onPatch({ alt: e.target.value })} data-testid={`${id}-alt`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={LABEL}>Caption (optional)</span>
          <input className={fieldClass} value={block.caption} maxLength={LIMITS.caption}
            onChange={(e) => onPatch({ caption: e.target.value })} data-testid={`${id}-caption`} />
        </label>
      </div>
    );
  }
  if (block.t === "h2") {
    return (
      <input className={cn(fieldClass, "font-semibold")} value={block.text} maxLength={LIMITS.text}
        aria-label={`Block ${n}: heading`} onChange={(e) => onPatch({ text: e.target.value })}
        data-testid={`${id}-text`} />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <textarea className={cn(fieldClass, "resize-y leading-relaxed")} rows={block.t === "ul" ? 4 : 5}
        value={block.text} aria-label={`Block ${n}: ${BLOCK_LABELS[block.t].toLowerCase()}`}
        onChange={(e) => onPatch({ text: e.target.value })} data-testid={`${id}-text`} />
      {block.t === "ul" && <span className={HINT}>One item per line.</span>}
    </div>
  );
}

export function JournalBlocksEditor({ blocks, onChange }: {
  blocks: BlockDraft[];
  onChange: (next: BlockDraft[]) => void;
}) {
  const listRef = React.useRef<HTMLOListElement>(null);
  // The block just added takes focus, so typing continues where the click was.
  const [focusKey, setFocusKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!focusKey) return;
    const field = listRef.current?.querySelector<HTMLElement>(`[data-block-key="${focusKey}"] :is(input, textarea)`);
    field?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const patch = (key: string, change: Patch) =>
    onChange(blocks.map((b) => (b.key === key ? { ...b, ...change } : b)));

  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next);
  };

  const add = (t: BlockKind) => {
    const block = newBlock(t);
    onChange([...blocks, block]);
    setFocusKey(block.key);
  };

  return (
    <div className="flex flex-col gap-3" data-testid="admin-journal-blocks">
      {blocks.length === 0 && <p className="text-md text-text-muted m-0">No blocks yet. Add the first one below.</p>}
      <ol ref={listRef} className="flex flex-col gap-3 list-none m-0 p-0">
        {blocks.map((block, index) => {
          const n = index + 1;
          return (
            <li key={block.key} data-block-key={block.key} data-testid={`admin-journal-block-${n}`}
              className="flex flex-col gap-2 border border-border rounded-md bg-bg-subtle p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="label-micro">{n}. {BLOCK_LABELS[block.t]}</span>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => move(index, -1)}
                    aria-label={`Move block ${n} up`} data-testid={`admin-journal-block-${n}-up`}>
                    Up
                  </Button>
                  <Button size="sm" variant="ghost" disabled={index === blocks.length - 1} onClick={() => move(index, 1)}
                    aria-label={`Move block ${n} down`} data-testid={`admin-journal-block-${n}-down`}>
                    Down
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onChange(blocks.filter((b) => b.key !== block.key))}
                    aria-label={`Remove block ${n}`} data-testid={`admin-journal-block-${n}-remove`}>
                    Remove
                  </Button>
                </div>
              </div>
              <BlockFields block={block} n={n} onPatch={(change) => patch(block.key, change)} />
            </li>
          );
        })}
      </ol>
      <div className="flex items-center gap-2 flex-wrap">
        <span className={LABEL}>Add</span>
        {KINDS.map((t) => (
          <Button key={t} size="sm" disabled={blocks.length >= LIMITS.blocks} onClick={() => add(t)}
            data-testid={`admin-journal-add-${t}`}>
            {BLOCK_LABELS[t]}
          </Button>
        ))}
      </div>
    </div>
  );
}
