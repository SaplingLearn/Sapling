import { NotetakerSkeleton } from "./NotetakerSkeleton";

// The notetaker's first paint, on a full load and on every navigation to it:
// its own three-column skeleton, not the shell's generic one.
export default function Loading() {
  return <NotetakerSkeleton />;
}
