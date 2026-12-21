/**
 * A `next/navigation` stand-in for page suites that read and WRITE the URL:
 * the router's params are the address bar's (jsdom's `window.location`), and
 * `router.replace` / `router.push` write the address bar and re-render
 * whoever reads the params, as the real router does.
 *
 *   vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
 *
 * `nav.search`, when set, is what the params say instead of the address bar:
 * the moment a client-side navigation is landing, when the router renders the
 * page for the new URL before writing it to the address bar.
 */
import React from "react";

export const nav = { search: null as string | null };

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("popstate", onChange);
  };
};
const snapshot = () => nav.search ?? window.location.search;

const go = (how: "push" | "replace") => (url: string) => {
  if (how === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
  notify();
};

const router = { push: go("push"), replace: go("replace"), back: () => window.history.back(), refresh: () => {}, prefetch: () => {} };

export const navigation = {
  useSearchParams: () => new URLSearchParams(React.useSyncExternalStore(subscribe, snapshot, snapshot)),
  usePathname: () => window.location.pathname,
  useRouter: () => router,
};
