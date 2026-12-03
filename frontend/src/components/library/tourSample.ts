import { useContext } from "react";
import { LibraryDocumentTourContext } from "@/components/onboarding/tour/tourNavigation";
import type { RowPropsFn } from "./useRowProps";
import type { Document } from "@/lib/types";

export const LIBRARY_TOUR_SAMPLE_ID = "tour-sample";

const LIBRARY_TOUR_SAMPLE: Document = {
  id: LIBRARY_TOUR_SAMPLE_ID,
  user_id: "",
  course_id: null,
  file_name: "Photosynthesis lecture notes (sample).pdf",
  category: "lecture_notes",
  summary: "Plants use light energy to turn carbon dioxide and water into sugars. These notes explain how chlorophyll captures light and how the Calvin cycle builds sugars.",
  concept_notes: [
    { name: "Chlorophyll", description: "A pigment that absorbs light energy." },
    { name: "Light-dependent reactions", description: "Reactions that capture energy from light." },
    { name: "Calvin cycle", description: "A process that uses captured energy to build sugars." },
  ],
  page_count: 1,
  created_at: "",
  processed_at: "2026-01-01T00:00:00Z",
};

export function useLibraryTourSample({
  data, scope, rowProps, menuId,
}: {
  data: { loading: boolean; loadError: boolean; documents: Document[] };
  scope: { rows: Document[]; source: Document[]; folderItems: unknown[]; isTrash: boolean };
  rowProps: RowPropsFn;
  menuId?: string;
}) {
  const practice = useContext(LibraryDocumentTourContext);
  const sample = practice && !data.loading && !data.loadError
    && !data.documents.length && !scope.isTrash ? LIBRARY_TOUR_SAMPLE : null;
  const documents = sample ? [...scope.rows, sample] : scope.rows;
  const menuDoc = menuId && menuId === sample?.id ? sample : scope.source.find(doc => doc.id === menuId);

  return {
    documents,
    sampleVisible: Boolean(sample),
    empty: documents.length + scope.folderItems.length === 0,
    rowProps: ((doc, index) => {
      const props = rowProps(doc, index);
      return doc === sample ? { ...props, readOnly: true, view: { ...props.view, anim: "none", delay: "0ms" } } : props;
    }) satisfies RowPropsFn,
    menuDoc,
    menuReadOnly: Boolean(sample && menuDoc === sample),
  };
}
