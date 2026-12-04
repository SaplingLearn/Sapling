'use client';

/**
 * The library pane (its own chunk): MA 242's files as the library's cards
 * (library/LibraryPanel DocCard, its grid view) on the sample documents
 * (lib/landing/slots/more-a/library): each a miniature first page built
 * from the document's own title, summary and first concept, with its type
 * and page count. The grid is the library's own (cards at least 250 px
 * wide), so a phone shows them one under another; it shows the first two.
 *
 * Illustrative: a card opens a document of the student's own, so nothing in
 * it is pressed.
 */
import { DocCard } from '@/components/library/LibraryPanel';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/more-a/library';
import { cn } from '@/lib/cn';

const still = () => {};

export function LibraryPane({ phone = false }: { phone?: boolean }) {
  const shown = phone ? LIBRARY_VIEWS.slice(0, 2) : LIBRARY_VIEWS;
  return (
    <div className={cn('grid grid-cols-[repeat(auto-fill,_minmax(250px,_1fr))] gap-6', phone ? 'p-4' : 'h-full content-center px-8 py-7')}>
      {shown.map(({ doc, view }) => (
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
  );
}
