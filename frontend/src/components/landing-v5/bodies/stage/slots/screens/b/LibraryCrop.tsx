'use client';

/**
 * The desk's Library page (screens variant b): MA 242's folder as the
 * Library's grid draws it (components/library/LibraryPanel DocCard: a
 * miniature first page made of the document's own title, summary and first
 * concept, its format and page count) on the page's sample documents
 * (lib/landing/slots/more-a/library), the lectures the study guide cites
 * first. A card's checkbox and "…" menu act on a student's own files, so
 * they are not drawn; as a picture nothing in it can be pressed. The first
 * two files, in two columns of 210 px: on the desk the first lies under the
 * calendar and the second shows beside it; a phone shows the first alone,
 * at its width.
 */
import { DocCard } from '@/components/library/LibraryPanel';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/more-a/library';
import { cn } from '@/lib/cn';

const still = () => {};

const NO_DEAD_ENDS = '[&_[data-testid^="library-doc"]>span]:hidden [&_button[aria-haspopup="dialog"]]:hidden';

export function LibraryCrop() {
  return (
    <div className={cn('w-full bg-bg px-3 pt-4 max-sm:px-4', NO_DEAD_ENDS)}>
      <div className="grid grid-cols-[210px_210px] justify-center gap-4 max-sm:grid-cols-1 max-sm:[&>*:nth-child(n+2)]:hidden">
        {LIBRARY_VIEWS.slice(0, 2).map(({ doc, view }) => (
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
