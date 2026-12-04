'use client';

/**
 * The tour's library page: MA 242's files as the library's own cards
 * (library/LibraryPanel DocCard, its grid view) on the page's sample
 * documents (lib/landing/slots/more-a/library), each a miniature first page
 * made of the document's own title, summary and first concept, with its type
 * and page count. The grid is the library's (cards at least 220 px wide), so
 * a phone shows them one under another, as the app does.
 *
 * The page's header row is left out: its search listens for "/" on the
 * whole window, which would take a key from the landing page. A card's
 * checkbox and "…" menu act on a student's own files, so they are not
 * drawn; as a picture nothing in it can be pressed.
 */
import { useEffect } from 'react';
import { DocCard } from '@/components/library/LibraryPanel';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/more-a/library';
import { cn } from '@/lib/cn';

const still = () => {};

const NO_DEAD_ENDS = '[&_[data-testid^="library-doc"]>span]:hidden [&_button[aria-haspopup="dialog"]]:hidden';

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function LibraryPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return (
    <div inert aria-hidden className={cn('h-full overflow-hidden bg-bg px-8 py-7 max-sm:px-4 max-sm:py-5', NO_DEAD_ENDS)}>
      <div className="grid grid-cols-[repeat(auto-fill,_minmax(220px,_1fr))] gap-6 max-sm:gap-4">
        {LIBRARY_VIEWS.map(({ doc, view }) => (
          <DocCard
            key={doc.id}
            view={view}
            doc={doc}
            isTrash={false}
            selected={false}
            checked={false}
            dimmed={false}
            menuOpen={false}
            showCourseDot={false}
            editing={false}
            draft=""
            onDraft={still}
            onCommit={still}
            onCancel={still}
            onSelect={still}
            onOpen={still}
            onCheck={still}
            onMenu={still}
            onRestore={still}
            onDragStart={still}
            onDragEnd={still}
          />
        ))}
      </div>
    </div>
  );
}
