import React from "react";

import { WorkspaceGate } from "@/components/workspace/WorkspaceGate";

export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceGate>{children}</WorkspaceGate>;
}
