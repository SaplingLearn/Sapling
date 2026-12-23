import React from "react";
import { JsonLd } from "@/components/JsonLd";
import { resolveSiteUrl } from "@/lib/deployGuard";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";

// Wraps the public / pre-auth surface (landing + marketing/legal pages) in the
// .public-surface scope, which carries the Layer-2 marketing tokens defined in
// globals.css. This is the structural home for the marketing layer — it replaces
// the ad-hoc per-page class and mirrors the (shell) group for the signed-in app.
// The landing page keeps its own .landing-page class for the mesh-background visual.
//
// It also states, once for every public page, who publishes the site and what
// the site is (schema.org Organization + WebSite, lib/seo.ts). The signed-in
// app is not indexed, so the root layout does not carry them.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const siteUrl = resolveSiteUrl(process.env);
  return (
    <div className="public-surface">
      <JsonLd data={organizationJsonLd(siteUrl)} />
      <JsonLd data={websiteJsonLd(siteUrl)} />
      {children}
    </div>
  );
}
