"use client";
import { use } from "react";

import { DocumentScreen } from "@/components/library/document/DocumentScreen";

export default function LibraryDocumentPage({ params, searchParams }: {
  params: Promise<{ docId: string }>;
  searchParams: Promise<{ again?: string }>;
}) {
  const docId = decodeURIComponent(use(params).docId);
  // Keyed, so moving from one document to another starts afresh.
  return <DocumentScreen key={docId} docId={docId} again={use(searchParams).again === "1"} />;
}
