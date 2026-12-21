import React from "react";
import { TopBar } from "@/components/TopBar";
import { AdminBackLink } from "./AdminHome";
import { AdminReauthBanner } from "./AdminReauthBanner";

/**
 * The top of an admin section or page that is not the console's home: the
 * link back to the home's cards, the title, the "Staff only" chip, and the
 * step-up banner under them. One frame for a console section
 * (`/admin?section=…`), `/admin/analytics` and `/admin/check-items`.
 */
export function AdminPageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <>
      <TopBar
        breadcrumb={<AdminBackLink />}
        title={title}
        subtitle={subtitle}
        actions={<span className="chip chip--err">Staff only</span>}
      />
      <AdminReauthBanner />
    </>
  );
}
