'use client';

/**
 * The library pane (its own chunk): MA 242's files as the library's cards
 * (library/LibraryPanel DocCard, its grid view) on the sample documents
 * (lib/landing/slots/more-a/library): each a miniature first page built
 * from the document's own title, summary and first concept, with its type
 * and page count. The grid is the library's own (cards at least 220 px
 * wide: a wide pane holds four in a row), so a phone shows them one under
 * another; it shows the first PHONE_FILES.
 *
 * Illustrative: a card opens a document of the student's own, so nothing in
 * it is pressed.
 */
import { DocCard } from '@/components/library/LibraryPanel';
import { LIBRARY_VIEWS, PHONE_FILES } from '@/lib/landing/slots/more-a/library';
import { cn } from '@/lib/cn';

const still = () => {};

/** A card's checkbox and its "…" menu act on a student's own files, so in
 *  this picture they are not drawn. */
const NO_DEAD_ENDS = '[&_[data-testid^="library-doc"]>span]:hidden [&_button[aria-haspopup="dialog"]]:hidden';

export function LibraryPane({ phone = false }: { phone?: boolean }) {
  const shown = phone ? LIBRARY_VIEWS.slice(0, PHONE_FILES) : LIBRARY_VIEWS;
  return (
    <div className={cn('grid grid-cols-[repeat(auto-fill,_minmax(220px,_1fr))] gap-6', NO_DEAD_ENDS, phone ? 'p-4' : 'px-10 py-8')}>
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
