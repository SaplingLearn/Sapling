import { FlashcardsLoading } from "@/components/flashcards/FlashcardsLoading";

// Flashcards' first paint, on a full load and on every navigation to it: the
// page's header over the home's skeleton, not the shell's generic one.
export default function Loading() {
  return <FlashcardsLoading />;
}
