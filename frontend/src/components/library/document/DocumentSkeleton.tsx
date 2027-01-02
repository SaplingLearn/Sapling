"use client";
import { SkeletonText, Skeleton } from "@/components/Skeleton";
import { FullHeightScreen } from "@/components/FullHeightScreen";
import { TopBar } from "@/components/TopBar";

import { DocumentBody } from "./DocumentBody";
import { DOCUMENT_BAR, DOCUMENT_PAGE, LibraryBack } from "./DocumentHeader";

/** The page in outline, for the route's first paint and while the list loads. */
export function DocumentSkeleton() {
  return (
    <FullHeightScreen className={DOCUMENT_PAGE}>
      <TopBar className={DOCUMENT_BAR} title={<Skeleton width="14ch" height="1em" />} subtitle={<Skeleton width="30ch" height="1em" />} actions={<LibraryBack />} />
      <div role="status" aria-busy="true" aria-label="Loading the document" data-testid="library-document-loading" className="md:min-h-0 md:flex-1">
        <DocumentBody
          tall
          pages={<div className="h-full bg-bg-soft p-5"><Skeleton height="100%" /></div>}
          found={<div className="flex flex-col gap-7 p-6"><SkeletonText lines={5} /><SkeletonText lines={7} /></div>}
        />
      </div>
    </FullHeightScreen>
  );
}
