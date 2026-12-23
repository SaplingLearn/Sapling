import type { Metadata } from "next";
import React, { Suspense } from "react";
import { ClaudeConsent, ConsentLoading } from "@/components/mcp/ClaudeConsent";

// The consent step of connecting Claude (Trov #168): the backend's
// /mcp/oauth/authorize sends a signed-in student here with `?request=<id>`.
// Outside the app shell, so no nav; the request read itself answers 401 when
// there is no session, and the page says so.
export const metadata: Metadata = {
  title: "Allow Claude · Sapling",
  robots: { index: false, follow: false },
};

export default function ConnectClaudePage() {
  return (
    <Suspense fallback={<ConsentLoading />}>
      <ClaudeConsent />
    </Suspense>
  );
}
