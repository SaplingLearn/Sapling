import { LibraryLoading } from "@/components/library/LibraryLoading";

// The Library's first paint, on a full load and on every navigation to it:
// its own skeleton, held until the page mounts and takes over.
export default function Loading() {
  return <LibraryLoading />;
}
