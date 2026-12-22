// @vitest-environment jsdom
/**
 * #188: a route transition paints a skeleton, never a blank <main>. Each
 * (shell) page ships its own loading.tsx, drawn like that page, so a full
 * load and a navigation open on the page's own frame.
 *
 * There is deliberately no generic (shell)/loading.tsx. As the outermost
 * boundary it was what a full load painted first: React outlines a large
 * boundary and queues its reveal (lib/streamedReveal.ts), so every page
 * opened on the same generic title-and-cards skeleton before swapping to its
 * own. And a page without its own loading.tsx would be covered by the
 * nearest one above it, i.e. another page's skeleton.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ToastProvider } from "@/components/ToastProvider";

afterEach(cleanup);

const SHELL = path.join(__dirname, "(shell)");

/** Every directory under (shell) that holds a page.tsx. */
function pageDirs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(dir, entry.name);
    if (fs.existsSync(path.join(sub, "page.tsx"))) out.push(sub);
    out.push(...pageDirs(sub));
  }
  return out;
}

// Joined with "/" on every platform: LOADERS is keyed by Vite's glob paths.
const PAGES = pageDirs(SHELL).map((d) => path.relative(SHELL, d).split(path.sep).join("/"));

/** Every (shell) loading.tsx, keyed by its directory relative to (shell).
 *  (The pattern can't name "(shell)": parentheses are glob syntax.) */
const SHELL_PREFIX = "./(shell)/";
type LoadingModule = { default: React.ComponentType };
// Vite's glob (vitest runs this file through Vite); the app's tsconfig does
// not load vite/client, so its type is spelled out here.
const glob = (import.meta as unknown as {
  glob: (pattern: string) => Record<string, () => Promise<LoadingModule>>;
}).glob("./**/loading.tsx");
const LOADERS: Record<string, () => Promise<LoadingModule>> = Object.fromEntries(
  Object.entries(glob)
    .filter(([file]) => file.startsWith(SHELL_PREFIX))
    .map(([file, load]) => [file.slice(SHELL_PREFIX.length).replace(/\/loading\.tsx$/, ""), load]),
);

/** Routes whose loading.tsx is the page itself in a waiting state, not a
 *  skeleton: nothing on it needs data before it can be drawn. */
const DRAWN_WHOLE: Record<string, string> = {
  "settings/connections": "its provider card renders as \"Checking…\" until the status loads",
};

describe("#188 per-route loading skeletons", () => {
  it("finds the (shell) pages", () => {
    expect(PAGES).toContain("dashboard");
    expect(PAGES.length).toBeGreaterThan(15);
  });

  it("has no generic (shell)/loading.tsx in front of every page", () => {
    expect(fs.existsSync(path.join(SHELL, "loading.tsx"))).toBe(false);
  });

  it.each(PAGES)("%s ships its own loading.tsx", (rel) => {
    expect(fs.existsSync(path.join(SHELL, rel, "loading.tsx"))).toBe(true);
  });

  it.each(PAGES.filter((rel) => !(rel in DRAWN_WHOLE)))("%s's loading.tsx renders a busy skeleton", async (rel) => {
    const { default: Loading } = await LOADERS[rel]();
    // The root layout's providers sit above every loading boundary.
    const { container } = render(<ToastProvider><Loading /></ToastProvider>);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelector(".skeleton")).not.toBeNull();
  });
});
