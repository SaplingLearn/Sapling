import { NotesLoading } from "@/components/notes/NotesLoading";

// The Notes page's first paint, on a full load and on every navigation to it.
// Without it the nearest boundary is the Library's, i.e. another page's
// skeleton.
export default function Loading() {
  return <NotesLoading />;
}
