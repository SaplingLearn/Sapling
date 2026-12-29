import { Notes } from "@/components/notes/Notes";

/**
 * One document's editable notes. The id comes from the route, so a link into
 * a document's notes is shareable and survives a reload.
 */
export default async function NotesPage({
  params, searchParams,
}: {
  params: Promise<{ docId: string }>;
  searchParams: Promise<{ create?: string }>;
}) {
  const { docId } = await params;
  const { create } = await searchParams;
  return <Notes documentId={docId} create={create === "1"} />;
}
