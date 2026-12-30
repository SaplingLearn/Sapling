"use client";
/**
 * Every page of a PDF in one scrolling column, with a page jump above it and,
 * where there is room, a rail of small pages beside it. Only the pages near
 * the screen are drawn (`usePageColumn`).
 */
import React from "react";

import { Icon } from "@/components/Icon";
import { FindBar } from "@/components/original/FindBar";
import { FindMarks } from "@/components/original/FindMarks";
import { PageWords } from "@/components/original/PageWords";
import { useFind } from "@/components/original/useFind";
import { useFindKey } from "@/components/original/useFindKey";
import { ZoomTools } from "@/components/original/ZoomTools";
import { PdfPage } from "@/components/pdf/PdfPage";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui";
import { fieldClass } from "@/components/ui/field";
import { PLACED, usePane, useTabScroll } from "@/components/workspace/WorkspaceContext";
import { cn } from "@/lib/cn";
import { useLatest } from "@/lib/notes/useLatest";
import { percentOf, type ZoomMode } from "@/lib/original/zoom";
import type { PageBox, PdfPages } from "@/lib/pdf/openPdf";

import type { PageShape } from "./pageLayout";
import { usePageColumn, usePageShapes, type PageColumn } from "./usePageColumn";

const COLUMN = { gap: 16, inset: 20, maxWidth: 960 };
const RAIL = { gap: 12, inset: 12, maxWidth: 104 };

/** A place to go: a page, and the words to mark on it. */
export interface PageTarget {
  page: number;
  boxes: PageBox[];
}

/** The pages of a column, each in a slot of its own size. */
function Pages({ column, count, children }: {
  column: PageColumn;
  count: number;
  children: (page: number, drawn: boolean) => React.ReactNode;
}) {
  const [first, last] = column.near;
  return Array.from({ length: count }, (_, i) => (
    <div
      key={i}
      data-page-slot={i + 1}
      className="absolute inset-x-0 mx-auto"
      style={{ top: column.layout.tops[i], width: column.width, height: column.layout.heights[i] }}
    >
      {children(i + 1, i + 1 >= first && i + 1 <= last)}
    </div>
  ));
}

function PageJump({ page, count, goTo, children }: {
  page: number;
  count: number;
  goTo: (page: number) => void;
  /** More tools, at the far end. */
  children?: React.ReactNode;
}) {
  // What is being typed; null shows the page being read.
  const [draft, setDraft] = React.useState<string | null>(null);
  const go = () => {
    const wanted = Number.parseInt(draft ?? "", 10);
    setDraft(null);
    if (Number.isFinite(wanted)) goTo(Math.min(count, Math.max(1, wanted)));
  };
  return (
    <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-bg-panel text-md text-text-dim">
      <Button variant="ghost" className="size-10 justify-center p-0" aria-label="Previous page" aria-disabled={page <= 1} onClick={() => { if (page > 1) goTo(page - 1); }}>
        <Icon name="chevron-up" size={16} />
      </Button>
      <Button variant="ghost" className="size-10 justify-center p-0" aria-label="Next page" aria-disabled={page >= count} onClick={() => { if (page < count) goTo(page + 1); }}>
        <Icon name="chevron-down" size={16} />
      </Button>
      <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); go(); }}>
        <label className="flex items-center gap-2">
          Page
          <input
            className={cn(fieldClass, "w-14 text-center tabular-nums")}
            inputMode="numeric"
            autoComplete="off"
            data-testid="library-document-page"
            value={draft ?? String(page)}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setDraft(e.target.value.replace(/\D/g, ""))}
            onBlur={() => { if (draft !== null) go(); }}
          />
        </label>
        <span className="tabular-nums whitespace-nowrap">of {count}</span>
      </form>
      {children}
    </div>
  );
}

/** Small pages down the side. One tab stop: the arrow keys walk it. */
function PageRail({ pdf, shapes, page, named, goTo }: {
  pdf: PdfPages;
  shapes: PageShape[];
  page: number;
  named: ReadonlySet<number>;
  goTo: (page: number) => void;
}) {
  const rail = usePageColumn(shapes, RAIL);
  const { goTo: showInRail, scroller } = rail;
  React.useEffect(() => { showInRail(Math.max(1, page - 1)); }, [page, showInRail]);

  const walk = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = Math.min(shapes.length, Math.max(1, page + step));
    goTo(next);
    scroller.current?.querySelector<HTMLElement>(`[data-page-slot="${next}"] button`)?.focus({ preventScroll: true });
  };

  return (
    <nav aria-label="Page thumbnails" className="hidden @min-[720px]:block w-32 shrink-0 border-r border-border bg-bg-subtle" onKeyDown={walk}>
      <div ref={scroller} onScroll={rail.onScroll} className="h-full overflow-y-auto overflow-x-hidden">
        <div className="relative m-3" style={{ height: rail.layout.total }}>
          <Pages column={rail} count={shapes.length}>
            {(n, drawn) => (
              <button
                type="button"
                tabIndex={n === page ? 0 : -1}
                aria-label={named.has(n) ? `Page ${n}, names a concept` : `Page ${n}`}
                aria-current={n === page ? "page" : undefined}
                onClick={() => goTo(n)}
                className={cn("relative block size-full overflow-hidden rounded-xs bg-bg-panel outline-offset-2 cursor-pointer", n === page ? "outline-2 outline-brand-forest" : "outline-1 outline-border-strong")}
              >
                {drawn && <PdfPage pdf={pdf} page={n} width={rail.width} />}
                <span className={cn("absolute right-1 bottom-1 rounded-xs px-1 text-2xs font-semibold tabular-nums", named.has(n) ? "bg-sap-200 text-sap-900" : "bg-bg-panel text-text-dim")}>{n}</span>
              </button>
            )}
          </Pages>
        </div>
      </div>
    </nav>
  );
}

function Column({ pdf, shapes, title, target, named }: PageViewerProps & { shapes: PageShape[] }) {
  const [zoom, setZoom] = React.useState<ZoomMode>("width");
  const column = usePageColumn(shapes, { ...COLUMN, maxWidth: Math.min(COLUMN.maxWidth, pdf.ownWidth ?? Infinity), zoom });
  const { goTo, scroller } = column;
  const { workspace } = usePane();
  useTabScroll(scroller, true);

  // Find and zoom come with the tabs.
  const find = useFind(pdf, column.page);
  const findInput = React.useRef<HTMLInputElement>(null);
  const findButton = React.useRef<HTMLButtonElement>(null);
  const openFind = () => { find.show(); findInput.current?.select(); };
  useFindKey(openFind, findInput);
  const latest = useLatest(goTo);
  const hit = find.at === null ? null : find.hits[find.at];
  const spot = hit && `${hit.page} ${hit.boxes[0]?.y ?? 0} ${(hit.boxes[0]?.x ?? 0) + (hit.boxes[0]?.w ?? 0) / 2}`;
  React.useEffect(() => {
    if (!spot) return;
    const [page, down, across] = spot.split(" ").map(Number);
    scroller.current?.dispatchEvent(new Event(PLACED));
    latest.current(page, down, across);
  }, [spot, latest, scroller]);

  React.useEffect(() => {
    if (!target) return;
    scroller.current?.dispatchEvent(new Event(PLACED));
    goTo(target.page, target.boxes[0]?.y ?? 0, target.boxes[0]?.x);
    // On a phone the pages may be off screen above the concept just picked.
    scroller.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
    // Only a new target moves the pages, never a new layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return (
    <>
      <PageRail pdf={pdf} shapes={shapes} page={column.page} named={named} goTo={goTo} />
      <div className="@container flex-1 min-w-0 flex flex-col">
        <PageJump page={column.page} count={pdf.pageCount} goTo={goTo}>
          {workspace && (
            <div className="ml-auto flex items-center gap-1">
              <ZoomTools percent={percentOf(column.width, shapes[0])} mode={zoom} set={setZoom} />
              <Button ref={findButton} variant="ghost" className="size-10 justify-center p-0" aria-label="Find in this document" title="Find" aria-expanded={find.open} data-testid="original-find" onClick={openFind}>
                <Icon name="search" size={16} />
              </Button>
            </div>
          )}
        </PageJump>
        <div className="relative flex-1 min-h-0">
          {find.open && <FindBar find={find} inputRef={findInput} onClose={() => { find.close(); findButton.current?.focus(); }} />}
          <div
            ref={scroller}
            onScroll={column.onScroll}
            role="region"
            aria-label={`Pages of ${title}`}
            // Scrolls with the keyboard: the arrows, Page Up and Down, Home and End.
            tabIndex={0}
            data-testid="library-document-pages"
            className={cn("size-full overflow-y-auto bg-bg-soft [scrollbar-gutter:stable] focus-visible:-outline-offset-2", zoom === "width" ? "overflow-x-hidden" : "overflow-x-auto")}
          >
            <div className="relative my-5" style={{ height: column.layout.total, minWidth: zoom === "width" ? undefined : column.width + 2 * COLUMN.inset }}>
              <Pages column={column} count={pdf.pageCount}>
                {(n, drawn) => (drawn ? (
                  <>
                    <PdfPage
                      pdf={pdf}
                      page={n}
                      width={column.width}
                      boxes={target?.page === n ? target.boxes : undefined}
                      label={`Page ${n} of ${pdf.pageCount}`}
                      className="rounded-xs shadow-md"
                    />
                    {/* In a tab a passage can be asked about, or noted. */}
                    {workspace && <FindMarks find={find} page={n} />}
                    {workspace && <PageWords pdf={pdf} page={n} width={column.width} />}
                  </>
                ) : <div className="size-full rounded-xs bg-bg-panel" />)}
              </Pages>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export interface PageViewerProps {
  pdf: PdfPages;
  title: string;
  /** Scrolls here and marks the words each time it is set. */
  target: PageTarget | null;
  /** The pages that name a concept. */
  named: ReadonlySet<number>;
}

export function PageViewer(props: PageViewerProps) {
  const shapes = usePageShapes(props.pdf);
  return (
    <div className="@container size-full">
      <div className="flex size-full">
        {shapes
          ? <Column {...props} shapes={shapes} />
          : <div className="flex-1 bg-bg-soft p-5"><Skeleton height="100%" /></div>}
      </div>
    </div>
  );
}
