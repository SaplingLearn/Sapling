import { TreeLoading } from "@/components/screens/TreeSkeleton";

// The Tree's first paint, on a full load and on every navigation to it: its
// TopBar, toolbar and graph skeleton, not the shell's generic one.
export default function Loading() {
  return <TreeLoading />;
}
