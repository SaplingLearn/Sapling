'use client';

/**
 * The desk's Library page (screens variant b): MA 242's folder as the
 * Library's grid draws it (components/library/LibraryPanel DocCard: a
 * miniature first page made of the document's own title, summary and first
 * concept, its format and page count) on the page's sample documents
 * (lib/landing/slots/more-a/library), the lectures the study guide cites
 * first. A card's checkbox and "…" menu act on a student's own files, so
 * they are not drawn; as a picture nothing in it can be pressed. The grid is
 * the Library's (cards at least 220 px wide), so a phone gets one column.
 */
import { DocCard } from '@/components/library/LibraryPanel';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/more-a/library';
import { cn } from '@/lib/cn';

const still = () => {};

const NO_DEAD_ENDS = '[&_[data-testid^="library-doc"]>span]:hidden [&_button[aria-haspopup="dialog"]]:hidden';

export function LibraryCrop() {
  return (
    <div className={cn('w-[780px] bg-bg px-6 pt-5 max-sm:w-full max-sm:px-4 max-sm:pt-4', NO_DEAD_ENDS)}>
      <div className="grid grid-cols-[repeat(auto-fill,_minmax(220px,_1fr))] gap-5 max-sm:gap-4">
        {LIBRARY_VIEWS.map(({ doc, view }) => (
          <DocCard
            key={doc.id}
            view={{ ...view, anim: 'none' }}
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
