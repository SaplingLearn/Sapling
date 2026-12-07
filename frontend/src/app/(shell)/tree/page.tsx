import { Suspense } from "react";
import { Tree } from "@/components/screens/Tree";
import { TreeLoading } from "@/components/screens/TreeSkeleton";

export default function TreePage() {
  return (
    <Suspense fallback={<TreeLoading />}>
      <Tree />
    </Suspense>
  );
}
