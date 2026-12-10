import { GraphModeSkeleton } from "@/components/graphMode/GraphModeSkeleton";

// Graph Mode's first paint while its page loads: its own ground, not the
// dashboard's skeleton (the loading.tsx above this one).
export default function GraphModeLoading() {
  return <GraphModeSkeleton />;
}
