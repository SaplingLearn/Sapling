import { OriginalView } from "@/components/original/OriginalView";

/** One document's original file. */
export default async function OriginalPage({
  params,
}: {
  params: Promise<{ docId: string }>;
}) {
  const { docId } = await params;
  return <OriginalView documentId={docId} />;
}
