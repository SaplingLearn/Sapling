"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";
import { ReportIssueFlow } from "./ReportIssueFlow";
import { Tooltip } from "./ui/Tooltip";

/** The top-nav layout's Settings + Report cluster (`TopNav`, phones too).
 *  The sidebar layout has neither here: both live in the rail's footer
 *  (`SideNav`). */
export function ShellActions() {
  const [reportOpen, setReportOpen] = useState(false);
  const pathname = usePathname();

  return (
    <>
      <div className="shell-actions" role="group" aria-label="Settings and support">
        <Tooltip content="Settings" placement="bottom">
          <Link href="/settings" className="shell-action" aria-label="Settings" aria-current={pathname?.startsWith("/settings") ? "page" : undefined}>
            <Icon name="setting" size={16} />
          </Link>
        </Tooltip>
        <Tooltip content="Report" placement="bottom">
          <button type="button" className="shell-action" aria-label="Report an issue" onClick={() => setReportOpen(true)}>
            <Icon name="bug" size={16} />
          </button>
        </Tooltip>
      </div>
      {reportOpen && createPortal(<ReportIssueFlow open onClose={() => setReportOpen(false)} />, document.body)}
    </>
  );
}
